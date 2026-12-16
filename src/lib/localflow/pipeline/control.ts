// control.ts — pure rules for Stop and Resume. No fs, no process: the server injects the facts it read.
// Sentences name a setting and never carry a value, a path or an id.

import crypto from "node:crypto";
import path from "node:path";
import { isValidCourseKey } from "@/lib/localflow/config";
import { DRIVE_INVALID } from "./newRunText";
import type { LaunchRecord, RunFile } from "./runfile";
import type { PendingItem, CompletedItem, CurrentCard, RunControl } from "./types";

// ---- resume blockers ---------------------------------------------------------------------------
// run.json is hostile data: exact allow-lists, absolute paths, real paths. The spawn uses the values the checks produced.

export const WORKLIST_TOO_LARGE = "too-large";

export interface ControlFacts {
  /** Real path of the run folder. */
  runDir: string;
  allowedPython: string;
  /** Real paths. */
  trainingRoots: string[];
  /** Real path of the Playbook root. */
  playbookRoot: string;
  /** The console's own environment (AWS settings are compared with it, never taken from the run). */
  serverEnv: Record<string, string | undefined>;
  exists: (p: string) => boolean;
  /** Real path, or null when missing. */
  realpath: (p: string) => string | null;
  /** SHA-256 of the file now; null when unreadable; WORKLIST_TOO_LARGE for a file over the size limit. Called last. */
  worklistSha256: (file: string) => string | null;
  secretAvailable: (name: string) => boolean;
  /** True when this path is an existing directory (the drive folder check). Absent counts as "not attached". */
  driveDirExists?: (p: string) => boolean;
}

const KNOWN_SECRETS = ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"];
export const DRIVER_VALUE = new Set(["--worklist", "--db-dir", "--out-root", "--shards", "--limit", "--workers", "--timeout-min", "--max-frame-m", "--id-col", "--key-col", "--class-col", "--shard-col", "--stages"]);
const PUSH_ROOT = "--push-root";
const DRIVE_ROOT = "--drive-root";
const DELETE_LOCAL = "--delete-local-after-push";
const DRIVER_BOOL = new Set(["--allow-partial-greens", "--allow-centerline-fallback", "--cutout", PUSH_ROOT, DRIVE_ROOT, DELETE_LOCAL]);
const TAIL_VALUE = new Set(["--labeler-model", "--bunker-model", "--green-model", "--green-osm-index"]);
const TAIL_BOOL = new Set(["--read-stats"]);
const MODEL_FLAGS = ["--labeler-model", "--bunker-model", "--green-model"];
const AWS_NAMES = ["AWS_PROFILE", "AWS_REGION", "AWS_DEFAULT_REGION"];

const shownFlag = (f: string): string => (/^--[a-z][a-z0-9-]{0,40}$/.test(f) ? f : "unreadable");
const shownName = (n: string): string => (/^[A-Z][A-Z0-9_]{0,63}$/.test(n) ? n : "unreadable");
const NOT_ALLOWED = (f: string): string => `The recorded start command has a setting the console does not allow (${shownFlag(f)}). Resume it from the terminal.`;
const TWICE = (f: string): string => `The recorded start command has a setting given twice (${shownFlag(f)}). Resume it from the terminal.`;
const UNEXPECTED = "The recorded start command has an unexpected word. Resume it from the terminal.";
const RELATIVE = (what: string): string => `The recorded start command uses a relative path (${what}).`;
const OUTSIDE_PLAYBOOK = (f: string): string => `A recorded path is outside the Playbook folder (${shownFlag(f)}).`;
const BAD_OUT_ROOT = "The recorded --out-root is not this run folder.";
const WL_MISSING = "The work list file is missing (--worklist).";
const abbreviates = (name: string, target: string): boolean => name.length >= 4 && target.startsWith(name);
const inside = (real: string, roots: string[]): boolean => roots.some((r) => real.startsWith(r + path.sep));

type Walked = { values: Map<string, string | true> } | { blocked: string };

/** Every token must be an allowed flag (exact name) or the value of a value flag; no flag twice. */
function walk(tokens: string[], valueFlags: Set<string>, boolFlags: Set<string>): Walked {
  const values = new Map<string, string | true>();
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.startsWith("--")) return { blocked: UNEXPECTED };
    const eq = tok.indexOf("=");
    const name = eq < 0 ? tok : tok.slice(0, eq);
    const isValue = valueFlags.has(name);
    if (!isValue && !boolFlags.has(name)) return { blocked: NOT_ALLOWED(name) };
    if (values.has(name)) return { blocked: TWICE(name) };
    if (!isValue) {
      if (eq >= 0) return { blocked: NOT_ALLOWED(name) };
      values.set(name, true);
      continue;
    }
    const v = eq >= 0 ? tok.slice(eq + 1) : tokens[++i];
    if (v === undefined || (eq < 0 && v.startsWith("--"))) return { blocked: UNEXPECTED };
    values.set(name, v);
  }
  return { values };
}

const TERMINAL_UPLOAD = (f: string): string => `This run uploads with settings given in the terminal (${shownFlag(f)}). Resume it from the terminal.`;
export const REMOVE_WITHOUT_UPLOAD = "This start removes local files without an upload.";
export const NO_PUSH_ROOT = "This run uploads finished courses, and upload is not set up on this console. Set PLAYBOOK_PUSH_ROOT where the console is started.";

/** True when the console's own environment has a non-empty PLAYBOOK_PUSH_ROOT. Only this boolean ever leaves the server. */
export const pushRootSet = (env: Record<string, string | undefined>): boolean => (env.PLAYBOOK_PUSH_ROOT ?? "") !== "";

export const UPLOAD_OR_DRIVE = "Choose the upload or the drive, not both.";
export const NO_DRIVE_ROOT = "No drive folder is set where the console was started.";
export const DRIVE_NOT_ATTACHED = "The drive is not attached. Attach it, then start again.";
export const DRIVE_UNAVAILABLE_NOTE = "Stopped: the drive was not available. Attach it, then resume.";
const DRIVE_ROOT_ENV = "PLAYBOOK_DRIVE_ROOT";

export type DriveState = "ready" | "unset" | "missing" | "invalid";

/** The twin of `parse_drive_root` in the driver's drive_store.py: the folder without trailing slashes, or null when the driver would refuse it
 *  (a backslash, a quote or a control character; not absolute; only slashes; an empty, `.` or `..` segment). */
function normalDriveRoot(v: string): string | null {
  if (/[\\'"\x00-\x1f\x7f]/.test(v) || !v.startsWith("/")) return null;
  const root = v.replace(/\/+$/, "");
  if (root === "") return null;
  return root.slice(1).split("/").some((s) => s === "" || s === "." || s === "..") ? null : root;
}

/** The drive folder of the console's own environment: unset (no value), invalid (a value the driver refuses), missing (the folder is not there: the drive is not attached)
 *  or ready (an existing directory, by `isDir`). Only this word ever leaves the server, never the value. */
export function driveState(env: Record<string, string | undefined>, isDir?: (p: string) => boolean): DriveState {
  const v = env[DRIVE_ROOT_ENV] ?? "";
  if (v === "") return "unset";
  const root = normalDriveRoot(v);
  if (root === null) return "invalid";
  return isDir?.(root) === true ? "ready" : "missing";
}

/** The sentence why a drive run cannot start now; null when the drive is ready. */
export const driveBlocker = (s: DriveState): string | null => (s === "ready" ? null : s === "unset" ? NO_DRIVE_ROOT : s === "invalid" ? DRIVE_INVALID : DRIVE_NOT_ATTACHED);

/** The first upload setting a recorded start may not carry, else null. Only a BARE --push-root or --drive-root (nothing after it, or another flag)
 *  and the full --delete-local-after-push are allowed; every other form, value, other --push* flag and abbreviation is a terminal setting. */
function terminalUploadFlag(tokens: string[]): string | null {
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (!tok.startsWith("--")) continue;
    const name = tok.includes("=") ? tok.slice(0, tok.indexOf("=")) : tok;
    const exact = tok === PUSH_ROOT || tok === DRIVE_ROOT || tok === DELETE_LOCAL;
    if ((name === PUSH_ROOT || name === DRIVE_ROOT) && tok === name) {
      const next = tokens[i + 1];
      if (next !== undefined && !next.startsWith("--")) return name;
    } else if (!exact && (name.startsWith("--push") || abbreviates(name, DELETE_LOCAL) || abbreviates(name, DRIVE_ROOT) || name === DRIVE_ROOT)) return name;
  }
  return null;
}

/** The specific sentence for settings given in the terminal and for non-main passes (matched by prefix, so abbreviations get them too). */
function specificFlag(tokens: string[]): string | null {
  const up = terminalUploadFlag(tokens);
  if (up !== null) return TERMINAL_UPLOAD(up);
  const names = tokens.filter((t) => t.startsWith("--")).map((t) => (t.includes("=") ? t.slice(0, t.indexOf("=")) : t));
  const other = names.find((f) => ["--reprocess", "--retry-sidecar", "--summary"].some((t) => abbreviates(f, t)));
  return other ? `This start was not a main pass (${shownFlag(other)}). The console resumes the main pass only.` : null;
}

const BAD_VALUE = (f: string): string => `The recorded start command has a value the console does not allow (${f}). Resume it from the terminal.`;
export const STAGES = new Set(["seed", "generate", "osmfill", "greens", "tees", "elevation", "sidecar", "trees", "cutout", "eval", "compat", "qc", "reviewpack"]);
const whole = (min: number, max: number) => (v: string): boolean => /^[1-9][0-9]{0,9}$/.test(v) && Number(v) >= min && Number(v) <= max;
const COLUMN = (v: string): boolean => /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(v);
export const VALUE_RULES: Record<string, (v: string) => boolean> = {
  "--workers": whole(1, 16), "--timeout-min": whole(1, 600), "--limit": whole(1, 100000),
  "--max-frame-m": (v) => /^[0-9]{1,12}(\.[0-9]{1,12})?$/.test(v) && Number(v) > 0 && Number(v) <= 100000,
  "--shards": (v) => /^[0-9][0-9,\-\/]{0,63}$/.test(v),
  "--id-col": COLUMN, "--key-col": COLUMN, "--class-col": COLUMN, "--shard-col": COLUMN,
  "--stages": (v) => { const n = v.split(","); return n.every((x) => STAGES.has(x)) && new Set(n).size === n.length; },
};

/** The first driver value that breaks its rule, as the sentence; null when all are fine. */
function badValue(driver: Map<string, string | true>): string | null {
  for (const [flag, rule] of Object.entries(VALUE_RULES)) {
    const v = driver.get(flag);
    if (typeof v === "string" && !rule(v)) return BAD_VALUE(flag);
  }
  return null;
}

export interface UploadChoice {
  /** An upload or a move to the drive is on (the shared upload rules apply to both). */
  on: boolean;
  removeLocal: boolean;
  /** A move to the drive (a bare --drive-root); `on` is then true as well. Absent for an upload or no upload. */
  drive?: boolean;
}

interface ParsedLaunch {
  driver: Map<string, string | true>;
  tail: Map<string, string | true>;
  upload: UploadChoice;
}

export function parseLaunchArgv(argv: string[]): ParsedLaunch | string {
  const cut = argv.indexOf("--");
  const driverTokens = cut < 0 ? argv : argv.slice(0, cut);
  const specific = specificFlag(driverTokens);
  if (specific) return specific;
  const driver = walk(driverTokens, DRIVER_VALUE, DRIVER_BOOL);
  if ("blocked" in driver) return driver.blocked;
  const bad = badValue(driver.values);
  if (bad) return bad;
  const tail = walk(cut < 0 ? [] : argv.slice(cut + 1), TAIL_VALUE, TAIL_BOOL);
  if ("blocked" in tail) return tail.blocked;
  const push = driver.values.has(PUSH_ROOT);
  const drive = driver.values.has(DRIVE_ROOT);
  if (push && drive) return UPLOAD_OR_DRIVE;
  const upload: UploadChoice = { on: push || drive, removeLocal: driver.values.has(DELETE_LOCAL), ...(drive ? { drive: true } : {}) };
  return upload.removeLocal && !upload.on ? REMOVE_WITHOUT_UPLOAD : { driver: driver.values, tail: tail.values, upload };
}

const NO_UPLOAD: UploadChoice = { on: false, removeLocal: false };

/** The upload choice of a recorded start; off when it does not parse. */
export function uploadOf(l: LaunchRecord): UploadChoice {
  const parsed = parseLaunchArgv(l.argv);
  return typeof parsed === "string" ? NO_UPLOAD : parsed.upload;
}

export const UPLOAD_CHANGED = "This run's upload setting changed. Look at the run again, then resume.";

/** True when what the page showed about upload is what the run's recorded start says now. No statement counts as "no upload". */
export const uploadShownMatches = (shown: UploadChoice | undefined, actual: UploadChoice): boolean =>
  shown === undefined ? !actual.on : shown.on === actual.on && shown.removeLocal === actual.removeLocal && (shown.drive ?? false) === (actual.drive ?? false);

function checkAbsolute(l: LaunchRecord): string | null {
  if (!path.isAbsolute(l.python)) return RELATIVE("python");
  if (!path.isAbsolute(l.script)) return RELATIVE("script");
  return path.isAbsolute(l.cwd) ? null : RELATIVE("working folder");
}

function checkPython(l: LaunchRecord, f: ControlFacts): string | null {
  if (path.resolve(l.python) !== path.resolve(f.allowedPython)) return "The recorded Python path is not the one the console allows.";
  return f.exists(l.python) ? null : "The recorded Python is missing.";
}

function checkScript(l: LaunchRecord, f: ControlFacts): string | null {
  const real = f.exists(l.script) ? f.realpath(l.script) : null;
  const wanted = f.trainingRoots.map((r) => path.join(r, "segformer_green", "golfapi_pipeline", "golfapi", "batch_us.py"));
  return real !== null && wanted.includes(real) ? null : "The recorded driver script is not batch_us.py inside the Training code folders.";
}

function checkOutRoot(v: string | true | undefined, f: ControlFacts): string | null {
  if (typeof v !== "string" || !path.isAbsolute(v)) return typeof v === "string" ? RELATIVE("--out-root") : BAD_OUT_ROOT;
  return f.realpath(v) === f.runDir ? null : BAD_OUT_ROOT;
}

function checkWorklistPath(v: string | true | undefined, f: ControlFacts): string | null {
  if (typeof v !== "string") return WL_MISSING;
  if (!path.isAbsolute(v)) return RELATIVE("--worklist");
  const real = f.realpath(v);
  if (real === null) return WL_MISSING;
  return inside(real, [f.playbookRoot]) ? null : OUTSIDE_PLAYBOOK("--worklist");
}

function checkDbDir(v: string | true | undefined, f: ControlFacts): string | null {
  if (v === undefined) return null;
  if (typeof v !== "string" || !path.isAbsolute(v)) return typeof v === "string" ? RELATIVE("--db-dir") : "The course database folder is missing (--db-dir).";
  const real = f.realpath(v);
  if (real === null) return "The course database folder is missing (--db-dir).";
  return inside(real, [f.playbookRoot]) ? null : OUTSIDE_PLAYBOOK("--db-dir");
}

function checkTailPaths(tail: Map<string, string | true>, f: ControlFacts): string | null {
  for (const flag of [...MODEL_FLAGS, "--green-osm-index"]) {
    const v = tail.get(flag);
    if (v === undefined) continue;
    if (typeof v !== "string" || !path.isAbsolute(v)) return RELATIVE(flag);
    const real = f.realpath(v);
    const roots = flag === "--green-osm-index" ? [f.playbookRoot] : f.trainingRoots;
    if (real === null || !inside(real, roots)) {
      return flag === "--green-osm-index" ? OUTSIDE_PLAYBOOK(flag) : `A recorded model path is outside the Training code folders (${flag}).`;
    }
  }
  return null;
}

function checkEnv(l: LaunchRecord, f: ControlFacts): string | null {
  if (l.env.CD_UPLOAD !== "none") return "This run did not have uploads switched off (CD_UPLOAD). Resume it from the terminal.";
  for (const [n, v] of Object.entries(l.env)) {
    if (n === "CD_UPLOAD" || n === "PATH" || AWS_NAMES.includes(n)) continue;
    if (n === "CLOUD_SOURCES_NAIP_YEAR" && /^\d{4}$/.test(v)) continue;
    return `The run used the setting ${shownName(n)}, which the console does not pass on. Resume it from the terminal.`;
  }
  const differs = AWS_NAMES.find((n) => (Object.hasOwn(l.env, n) ? l.env[n] : undefined) !== (f.serverEnv[n] || undefined));
  return differs ? `The setting ${differs} differs between the run and the console.` : null;
}

function checkSecrets(l: LaunchRecord, f: ControlFacts): string | null {
  for (const name of l.secretEnv) {
    if (!KNOWN_SECRETS.includes(name)) return `The run used a secret setting the console does not know (${shownName(name)}).`;
    if (!f.secretAvailable(name)) return `The setting ${name} is not available to the console.`;
  }
  return null;
}

/** `--only-keys` and `--rerun-from`, either form: a start that carries them is a "run again", never a normal start. */
const isRerunFlag = (t: string): boolean => ["--only-keys", "--rerun-from"].some((f) => t === f || t.startsWith(`${f}=`));
const NOT_NORMAL_START = "The recorded start of this run is not a normal start. Start it once from the terminal.";
const WL_CHANGED = "The work list changed since this run started (--worklist).";
export const WL_CHANGED_AFTER_PREVIEW = "The work list changed after the preview. Open the preview again.";

/** The work list must exist and be readable in size; `want` (when given) is the hash it must have, else `want.changed` is the sentence. */
function checkHash(wl: string, f: ControlFacts, want?: { sha: string | null; changed: string }): string | null {
  const real = f.realpath(wl);
  const sha = real === null ? null : f.worklistSha256(real);
  if (sha === WORKLIST_TOO_LARGE) return "The work list file is too large to check (--worklist).";
  if (sha === null) return WL_MISSING;
  return want === undefined || (want.sha !== null && want.sha === sha) ? null : want.changed;
}

function checkPaths(l: LaunchRecord, p: ParsedLaunch, f: ControlFacts): string | null {
  if (!f.exists(l.cwd) || f.realpath(l.cwd) === null) return "The recorded working folder is missing.";
  return checkOutRoot(p.driver.get("--out-root"), f) ?? checkWorklistPath(p.driver.get("--worklist"), f) ?? checkDbDir(p.driver.get("--db-dir"), f)
    ?? checkTailPaths(p.tail, f);
}

function launchBlocker(run: RunFile, facts: ControlFacts, want?: { sha: string | null; changed: string }): string | null {
  const l = run.launch;
  if (l === null || run.controlVersion < 1) {
    return "This run was started by older driver code that did not record its start command. Start it again from the terminal with the same folder name.";
  }
  if (l.argv.includes("<redacted>")) {
    const cutAt = l.argv.indexOf("--");
    const terminal = terminalUploadFlag(cutAt < 0 ? l.argv : l.argv.slice(0, cutAt)); // an upload value hidden by the driver is the more exact reason
    return terminal !== null ? TERMINAL_UPLOAD(terminal) : "The recorded start command holds a hidden value, so the console cannot rebuild it. Start it again from the terminal.";
  }
  if (l.argv.some((t) => t === "--plan" || t.startsWith("--plan=") || isRerunFlag(t))) return NOT_NORMAL_START;
  const early = checkAbsolute(l);
  if (early) return early;
  const parsed = parseLaunchArgv(l.argv);
  if (typeof parsed === "string") return parsed;
  const driveNo = parsed.upload.drive === true ? driveBlocker(driveState(facts.serverEnv, facts.driveDirExists)) : null;
  if (driveNo !== null) return driveNo;
  if (parsed.upload.on && parsed.upload.drive !== true && !pushRootSet(facts.serverEnv)) return NO_PUSH_ROOT;
  const wl = parsed.driver.get("--worklist") as string;
  return checkPython(l, facts) ?? checkScript(l, facts) ?? checkPaths(l, parsed, facts) ?? checkEnv(l, facts) ?? checkSecrets(l, facts)
    ?? checkHash(wl, facts, want);
}

/** The first failing check as a fixed sentence, or null when the recorded start may be run again. */
export function resumeBlocker(run: RunFile, facts: ControlFacts): string | null {
  return launchBlocker(run, facts, { sha: run.worklist?.sha256 ?? null, changed: WL_CHANGED });
}

/** Every check of resumeBlocker except the work list hash comparison (the list must still exist and be readable).
 *  With `confirmedSha` (the hash the owner saw in the preview) the list must have exactly that hash. */
export function startBlocker(run: RunFile, facts: ControlFacts, confirmedSha?: string): string | null {
  return launchBlocker(run, facts, confirmedSha === undefined ? undefined : { sha: confirmedSha, changed: WL_CHANGED_AFTER_PREVIEW });
}

/** The recorded --worklist value of a launch that parses, else null (only for a launch that passed the checks). */
export function worklistPathOf(l: LaunchRecord): string | null {
  const parsed = parseLaunchArgv(l.argv);
  const v = typeof parsed === "string" ? undefined : parsed.driver.get("--worklist");
  return typeof v === "string" ? v : null;
}

/** The recorded --db-dir value of a launch that parses, else null (it is optional in a recorded start). */
export function dbDirOf(l: LaunchRecord): string | null {
  const parsed = parseLaunchArgv(l.argv);
  const v = typeof parsed === "string" ? undefined : parsed.driver.get("--db-dir");
  return typeof v === "string" ? v : null;
}

const OWN_COLUMN_FLAGS = ["--id-col", "--key-col", "--class-col", "--shard-col"];

/** True when the recorded start names its own work list columns (the work list tool reads the standard ones only). */
export function usesOwnColumns(l: LaunchRecord): boolean {
  const parsed = parseLaunchArgv(l.argv);
  return typeof parsed !== "string" && OWN_COLUMN_FLAGS.some((f) => parsed.driver.has(f));
}

// ---- run again ---------------------------------------------------------------------------------

/** The steps a "run again" may start from (never seed or prefetch). The driver has the last word.
 *  No trees: its 50 m cut needs the side file planned with it, and sidecar runs before trees, so starting at trees leaves a stale green grid. */
export const RERUN_START_STAGES: readonly string[] = ["generate", "osmfill", "greens", "tees", "elevation", "sidecar", "cutout", "eval", "compat", "qc", "reviewpack"];
export const MAX_RERUN_KEYS = 10;

/** The steps a "run again" of this run may start from: the run's recorded step list (its `--stages` value, else the run file's
 *  defaults, plus cutout when the recorded launch has `--cutout`) kept to RERUN_START_STAGES, in the run's step order. */
export function rerunStagesFor(run: RunFile): string[] {
  const l = run.launch;
  const parsed = l === null ? null : parseLaunchArgv(l.argv);
  if (parsed === null || typeof parsed === "string") return [];
  const arg = parsed.driver.get("--stages");
  const named = typeof arg === "string" ? arg.split(",") : run.defaultStages;
  const asked = new Set(parsed.driver.has("--cutout") ? [...named, "cutout"] : named);
  const order = run.stageOrder.length > 0 ? run.stageOrder : [...RERUN_START_STAGES];
  return order.filter((s, i) => asked.has(s) && RERUN_START_STAGES.includes(s) && order.indexOf(s) === i);
}

export const BAD_RERUN_KEYS = "Choose between 1 and 10 different courses.";
export const BAD_RERUN_FROM = "This step cannot be run again for this run.";

/** The sentence for a "run again" request that breaks a rule (keys one to ten, each valid and different; `from` in the run's steps); null when it is fine. */
export function rerunInputBlocker(run: RunFile, keys: unknown, from: unknown): string | null {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > MAX_RERUN_KEYS) return BAD_RERUN_KEYS;
  if (!keys.every((k) => typeof k === "string" && isValidCourseKey(k)) || new Set(keys).size !== keys.length) return BAD_RERUN_KEYS;
  return typeof from === "string" && rerunStagesFor(run).includes(from) ? null : BAD_RERUN_FROM;
}

/** What a run-again check confirms: SHA-256 hex over the fresh work list hash, the run's `startedAt`, the keys sorted, the step and the parsed upload choice. */
export function rerunToken(sha: string, startedAt: string, keys: string[], from: string, upload: UploadChoice): string {
  return crypto.createHash("sha256").update(JSON.stringify([sha, startedAt, [...keys].sort(), from, upload.on, upload.removeLocal, upload.drive === true])).digest("hex");
}

/** What a plain start's check confirms: SHA-256 hex over the work list hash, the run's `startedAt` and the parsed upload choice
 *  (so a run.json rewritten after the preview, with the same `startedAt` and other upload flags, is refused). */
export function startToken(sha: string, startedAt: string, upload: UploadChoice): string {
  return crypto.createHash("sha256").update(JSON.stringify(["start", sha, startedAt, upload.on, upload.removeLocal, upload.drive === true])).digest("hex");
}

/** The run-again command: the recorded argv with the two flags (and `--plan` for a preview) put before the `--` separator, so they stay driver flags.
 *  A preview runs the checked python directly; a start goes through caffeinate like Resume. Inputs must have passed rerunInputBlocker. */
export function buildRerunSpec(l: LaunchRecord, checked: CheckedPaths, keys: string[], from: string, plan: boolean): ResumeSpec {
  const cut = l.argv.indexOf("--");
  const flags = [...(plan ? ["--plan"] : []), "--only-keys", keys.join(","), "--rerun-from", from];
  const argv = cut < 0 ? [...l.argv, ...flags] : [...l.argv.slice(0, cut), ...flags, ...l.argv.slice(cut)];
  return plan
    ? { command: checked.python, args: ["-B", "-u", checked.script, ...argv], cwd: checked.cwd }
    : { command: "/usr/bin/caffeinate", args: ["-i", checked.python, "-u", checked.script, ...argv], cwd: checked.cwd };
}

// ---- the command and its environment -----------------------------------------------------------

export interface ResumeSpec {
  command: string;
  args: string[];
  cwd: string;
}

/** The values the checks produced; the spawn uses these and never the recorded strings. */
export interface CheckedPaths {
  python: string;
  script: string;
  cwd: string;
}

/** The checked values for a launch that passed `resumeBlocker`; null when a real path cannot be found. */
export function checkedPaths(l: LaunchRecord, f: ControlFacts): CheckedPaths | null {
  const script = f.realpath(l.script);
  const cwd = f.realpath(l.cwd);
  return script === null || cwd === null ? null : { python: f.allowedPython, script, cwd };
}

/** The argument list to spawn (never a shell string). */
export function buildResumeSpec(l: LaunchRecord, checked: CheckedPaths): ResumeSpec {
  return { command: "/usr/bin/caffeinate", args: ["-i", checked.python, "-u", checked.script, ...l.argv], cwd: checked.cwd };
}

// Names cleared from the console's environment so the driver starts clean (PATH and AWS_* are kept: they are the console's own).
const CLEAN_EXACT = new Set([
  "GOLFAPI_DB_DIR", "GOLFAPI_MOCK", "GOLFAPI_MOCK_DIR", "REVIEW_ALT_YEARS", "LIDAR_INDEX_DIR", "OSM_BATCH_ROOT", "LAYERBUNDLE",
  "PLAYBOOK_PRINT_CACHE", "PLAYBOOK_NAIP_SOURCE_CACHE", "PLAYBOOK_NAIP_SOURCE_CACHE_MAX_MB", "PLAYBOOK_NAIP_OFFLINE", "PLAYBOOK_LIDAR_OFFLINE",
  "PLAYBOOK_ELEV_OFFLINE", "PLAYBOOK_ALLOW_CENTERLINE_FALLBACK", "PLAYBOOK_READ_STATS", "PLAYBOOK_NAIP_TRACE", "PLAYBOOK_STAGE",
]);
const PUSH_ROOT_ENV = "PLAYBOOK_PUSH_ROOT";
const PUSH_CLASS_ENV = "PLAYBOOK_PUSH_STORAGE_CLASS";
const PUSH_CLASSES = new Set(["STANDARD", "STANDARD_IA", "GLACIER_IR"]);
const LIST_PREFIXES = ["CD_", "CLOUD_SOURCES_"];
const WEB_EXACT = new Set(["NODE_ENV", "NODE_OPTIONS", "PORT"]);
const WEB_PREFIXES = ["NEXT_", "__NEXT", "BOOK_", "LOCAL_", "TURBOPACK"];

const isCleared = (n: string): boolean =>
  CLEAN_EXACT.has(n) || LIST_PREFIXES.some((p) => n.startsWith(p)) || WEB_EXACT.has(n) || WEB_PREFIXES.some((p) => n.startsWith(p))
  || KNOWN_SECRETS.includes(n) || n === PUSH_ROOT_ENV || n === PUSH_CLASS_ENV || n === DRIVE_ROOT_ENV;

/** Secret-looking names are dropped from the console's environment, except AWS_* (the driver may need the owner's AWS credentials). */
const looksSecret = (n: string): boolean => /SECRET|KEY|TOKEN|PASSWORD/i.test(n) && !n.startsWith("AWS_");

/** A new environment for the resumed driver; `baseEnv` and `launch` are not changed. Only CD_UPLOAD=none and a 4-digit NAIP year come from the run.
 *  `upload` (the argv has a bare --push-root): the archive root, and the storage class when it is one of the three allowed, come from the console's own environment.
 *  An UploadChoice with `drive` (a bare --drive-root) gets the drive folder from the console's environment instead, and never the archive root. */
export function childEnv(baseEnv: Record<string, string | undefined>, launch: LaunchRecord, secrets: Record<string, string>, choice: UploadChoice = { on: false, removeLocal: false }): Record<string, string> {
  const drive = choice.drive === true;
  const upload = !drive && choice.on;
  const out: Record<string, string> = {};
  for (const [n, v] of Object.entries(baseEnv)) if (v !== undefined && !isCleared(n) && !looksSecret(n)) out[n] = v;
  out.CD_UPLOAD = "none";
  const year = launch.env.CLOUD_SOURCES_NAIP_YEAR;
  if (year !== undefined && /^\d{4}$/.test(year)) out.CLOUD_SOURCES_NAIP_YEAR = year;
  for (const n of KNOWN_SECRETS) if (secrets[n]) out[n] = secrets[n];
  const klass = baseEnv[PUSH_CLASS_ENV];
  if (upload && pushRootSet(baseEnv)) out[PUSH_ROOT_ENV] = baseEnv[PUSH_ROOT_ENV] as string;
  if (upload && klass !== undefined && PUSH_CLASSES.has(klass)) out[PUSH_CLASS_ENV] = klass;
  if (drive && (baseEnv[DRIVE_ROOT_ENV] ?? "") !== "") out[DRIVE_ROOT_ENV] = baseEnv[DRIVE_ROOT_ENV] as string;
  return out;
}

// ---- the phase -----------------------------------------------------------------------------------

export interface ControlStateInput {
  hasRunFile: boolean;
  alive: boolean;
  controlVersion: number;
  stopRequested: boolean;
  pauseRequested: boolean;
  endedReason: string | null;
  endedAt: string | null;
  blocker: string | null;
  unfinished: number;
  /** A course process the dead driver started is still running (see earlierProcessAlive). */
  earlierAlive: boolean;
  /** startBlocker of the run (null = passes); omitted by callers that do not offer Start. */
  startBlocker?: string | null;
  /** The run folder's lock is held by a live driver on this host. */
  lockHeld?: boolean;
}

export const RESUME_WAIT = "A course process from the earlier start still seems to be running (checked by process id). Resume becomes available when it ends.";

export const START_WAIT = "A course process from the earlier start still seems to be running (checked by process id). Starting becomes available when it ends.";
export const ALREADY_RUNNING = "This run is already running.";
export const LOCK_HELD = "Another driver holds the lock of this run folder.";

/** Why "Run the list" is not offered; null when it is. Mirrors the refusals of startRun. */
function startBlockedOf(i: ControlStateInput): string | null {
  if (!i.hasRunFile) return "This run has no record of its start, so the console cannot start it again.";
  if (i.alive) return ALREADY_RUNNING;
  if (i.earlierAlive) return START_WAIT;
  if (i.lockHeld) return LOCK_HELD;
  return i.startBlocker ?? null;
}

/** Why "Add courses" is not offered: the launch and path checks only (a live driver, an earlier process or a lock do not matter). */
function addBlockedOf(i: ControlStateInput): string | null {
  return i.hasRunFile ? (i.startBlocker ?? null) : "This run has no record of its start, so the console cannot start it again.";
}

const OLD_DRIVER_STOP = "This run was started by older driver code. Stop it in its terminal with Ctrl-C.";
const NO_PAUSE = "This run was started by driver code that has no pause. Stop is available.";
const NO_RUN_FILE = "This run has no record of its start, so the console cannot start it again.";

/** Work out the RunControl of a run from facts only. */
export function controlState(i: ControlStateInput): RunControl {
  const startBlocked = startBlockedOf(i);
  const root = startBlocked !== null && ROOT_BLOCKERS.includes(startBlocked);
  return { ...controlBase(i), startBlocked, ...(root ? { startRootBlocked: true } : {}), addBlocked: addBlockedOf(i) };
}

/** The start blockers about the upload root or the drive (the page shows them in the run bar). */
const ROOT_BLOCKERS: readonly string[] = [NO_PUSH_ROOT, NO_DRIVE_ROOT, DRIVE_NOT_ATTACHED, DRIVE_INVALID];

function controlBase(i: ControlStateInput): Omit<RunControl, "startBlocked" | "addBlocked"> {
  if (!i.hasRunFile) {
    return { phase: "unknown", canStop: false, stopBlocked: null, canPause: false, pauseBlocked: null, resumable: false, canResume: false, resumeBlocked: NO_RUN_FILE, resumeWait: null, unfinished: i.unfinished, endedAt: null };
  }
  const resumable = i.blocker === null;
  const base = { resumable, resumeBlocked: i.blocker, unfinished: i.unfinished };
  if (i.alive) {
    const pause = i.pauseRequested && i.controlVersion >= 2; // an older driver never reads pause.json
    const waiting = i.stopRequested || pause;
    return {
      ...base, phase: i.stopRequested ? "stopping" : pause ? "pausing" : "running", canStop: i.controlVersion >= 1 && !i.stopRequested,
      stopBlocked: i.controlVersion < 1 ? OLD_DRIVER_STOP : null, canPause: i.controlVersion >= 2 && !waiting,
      pauseBlocked: i.controlVersion === 1 && !waiting ? NO_PAUSE : null, canResume: false, resumeWait: null, endedAt: null,
    };
  }
  const wait = i.earlierAlive ? RESUME_WAIT : null;
  const finished = i.endedReason === "finished" || i.unfinished === 0;
  return {
    ...base, phase: finished ? "finished" : resumable ? "paused" : "stopped", canStop: false, stopBlocked: null, canPause: false, pauseBlocked: null,
    canResume: resumable && i.unfinished > 0 && wait === null, resumeWait: wait, endedAt: i.endedAt,
    ...(i.endedReason === "drive-unavailable" ? { endNote: DRIVE_UNAVAILABLE_NOTE } : {}),
  };
}

/** Courses a new start would run: pending, failed without a done mark, and left markers (stalled cards). */
export function unfinishedCount(b: { pending: PendingItem[] | null; completed: CompletedItem[]; current: CurrentCard[] }): number {
  return (b.pending?.length ?? 0) + b.completed.filter((c) => c.retryOnResume).length + b.current.filter((c) => c.stalled).length;
}
