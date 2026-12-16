// controlServer.ts — SERVER-ONLY: the only code of the pipeline console that writes. Stop writes state/control/stop.json;
// Resume starts the driver again from the recorded start command after control.ts has checked it.
// The recorded start command (paths, argv, env) never appears in an answer: only fixed sentences and a scrubbed log tail.

import { spawn, spawnSync, type SpawnOptions } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { scrubSecret } from "@/lib/localflow/book";
import { loadIdSecret } from "@/lib/localflow/bookServer";
import { ALREADY_RUNNING, buildRerunSpec, buildResumeSpec, childEnv, LOCK_HELD, RESUME_WAIT, rerunInputBlocker, rerunToken, START_WAIT, startToken, UPLOAD_CHANGED, uploadOf, uploadShownMatches, WL_CHANGED_AFTER_PREVIEW, type CheckedPaths, type UploadChoice } from "./control";
import { blockerFor, checkedFor, currentWorklistSha, earlierProcessAlive, controlDirOf, forgetBlocker, lockHeldBy, pauseWaiting, stopWaiting, worklistRealPath, type PlanRequest, type PlanResult, type SpawnHandle, type SpawnRequest } from "./controlFacts";
import { MISSING_REASON, rerunBlockReason } from "./archive";
import { archiveOf } from "./archiveServer";
import { ADDING, addInProgress, beginStart } from "./listLocks";
import { buildPlanSpec, parsePlanLine, toPlanResponse } from "./plan";
import { lstatOrNull } from "./lstatOrNull";
import { courseDir, isValidRunId, ledgerPath, stateDir } from "./paths";
import { redactIds, redactValues } from "./redact";
import { driverRefusalText, NO_RERUN_YET } from "./rerunText";
import type { LaunchRecord, RunFile } from "./runfile";
import { boardKeysFor, ctxOf, driverAlive, listRuns, readLedger, readMarkers, readRun, vendorIdsFor, type Ctx, type ServerOpts } from "./server";
import type { PlanResponse, RunPhase } from "./types";

export type { SpawnRequest, SpawnHandle, PlanRequest, PlanResult } from "./controlFacts";

type Refused = { ok: false; status: 404 | 409 | 500; error: string; detail: string | null };
export type ControlOutcome = { ok: true; phase: RunPhase; note: string | null } | Refused;
export type PlanOutcome = { ok: true; plan: PlanResponse } | Refused;

const refuse = (error: string): Refused => ({ ok: false, status: 409, error, detail: null });
const NOT_FOUND: Refused = { ok: false, status: 404, error: "no such run", detail: null };
const OLD_DRIVER = "This run was started by older driver code. Stop it in its terminal with Ctrl-C.";
const NO_PAUSE = "This run was started by driver code that has no pause. Stop is available.";
const CONTROL_LINK = "The control folder is a link, so the console will not write there.";

/** The "run again" the owner chose (inputs not yet checked: begin and planGated check them before anything is spawned). */
type RerunSpec = { keys: string[]; from: string; token?: string };
const UNKNOWN_COURSE = "A chosen course is not part of this run.";

/** The sentence for a run-again request that breaks a rule or names a course this run has no record of; null when it is fine. */
function rerunBlocked(root: string, id: string, run: RunFile, r: RerunSpec): string | null {
  const bad = rerunInputBlocker(run, r.keys, r.from);
  if (bad !== null) return bad;
  const known = boardKeysFor(root, id);
  if (!r.keys.every((k) => known.has(k))) return UNKNOWN_COURSE;
  return goneFolderReason(root, id, r.keys);
}

/** The first reason a named course's local folder is not there (one lstat per key), else null. */
function goneFolderReason(root: string, id: string, keys: string[]): string | null {
  const rows = readLedger(ledgerPath(root, id)).rows;
  for (const key of keys) {
    if (lstatOrNull(courseDir(root, id, key)) !== null) continue; // the one lstat of a key whose folder is there
    const a = archiveOf(root, id, key, rows.filter((r) => r.key === key)); // gone: removed after a checked upload, or missing
    return rerunBlockReason(a.local) ?? MISSING_REASON;
  }
  return null;
}

export const isListed = (root: string, id: string, o?: ServerOpts): boolean => isValidRunId(id) && listRuns(root, o).some((r) => r.id === id);

/** Make sure state and state/control are real folders (create control when missing); a sentence when not. */
function ensureControlDir(root: string, id: string): string | null {
  try {
    if (!fs.lstatSync(stateDir(root, id)).isDirectory()) return CONTROL_LINK;
    const dir = controlDirOf(root, id);
    try {
      return fs.lstatSync(dir).isDirectory() ? null : CONTROL_LINK;
    } catch {
      fs.mkdirSync(dir);
      return null;
    }
  } catch {
    return CONTROL_LINK;
  }
}

// ---- stop and pause ---------------------------------------------------------------------------

/** Write a request file in state/control: temp file (exclusive create, random name), then rename. */
function writeRequest(root: string, id: string, fileName: "stop.json" | "pause.json", now: number, failure: string): ControlOutcome | null {
  const bad = ensureControlDir(root, id);
  if (bad) return refuse(bad);
  const dir = controlDirOf(root, id);
  const tmp = path.join(dir, `${fileName}.tmp-${crypto.randomBytes(8).toString("hex")}`);
  try {
    fs.writeFileSync(tmp, JSON.stringify({ requestedAt: new Date(now).toISOString(), by: "console" }), { mode: 0o600, flag: "wx" });
    fs.renameSync(tmp, path.join(dir, fileName));
    return null;
  } catch {
    return { ok: false, status: 500, error: failure, detail: null };
  }
}

/** Ask a live driver to stop: write state/control/stop.json (temp file, then rename). */
export function requestStop(root: string, id: string, opts?: ServerOpts): ControlOutcome {
  if (!isListed(root, id, opts)) return NOT_FOUND;
  const c = ctxOf(opts);
  const run = readRun(root, id);
  if (run === null || !driverAlive(run, c)) return refuse("This run is not running, so there is nothing to stop.");
  if (stopWaiting(root, id)) return { ok: true, phase: "stopping", note: "A stop request is already waiting." };
  if (run.controlVersion < 1) return refuse(OLD_DRIVER);
  const failed = writeRequest(root, id, "stop.json", c.now(), "The stop request could not be written.");
  return failed ?? { ok: true, phase: "stopping", note: "Stop requested. The driver ends within about 40 seconds." };
}

/** Ask a live driver to pause: finish the running courses, start no new one, then exit (state/control/pause.json). */
export function requestPause(root: string, id: string, opts?: ServerOpts): ControlOutcome {
  if (!isListed(root, id, opts)) return NOT_FOUND;
  const c = ctxOf(opts);
  const run = readRun(root, id);
  if (run === null || !driverAlive(run, c)) return refuse("This run is not running, so there is nothing to pause.");
  if (run.controlVersion < 2) return refuse(NO_PAUSE);
  if (stopWaiting(root, id)) return refuse("A stop request is already waiting. Pause is not needed.");
  if (pauseWaiting(root, id)) return refuse("A pause request is already waiting.");
  const failed = writeRequest(root, id, "pause.json", c.now(), "The pause request could not be written.");
  return failed ?? { ok: true, phase: "pausing", note: "Pause requested. Running courses finish first; this can take several minutes." };
}

// ---- resume -----------------------------------------------------------------------------------

const POLL_MS = 250;
const POLL_TRIES = 32; // 8 s
const LOG_READ_BYTES = 20_000;
const DETAIL_LINES = 5;
const DETAIL_CHARS = 600;
const NO_DETAIL = "The driver ended right after starting. Its output is in state/control/ in the run folder.";

function inFlight(): Set<string> {
  const g = globalThis as { __pipelineResumeInFlight?: Set<string> };
  return (g.__pipelineResumeInFlight ??= new Set<string>());
}

function realSpawn(req: SpawnRequest): SpawnHandle {
  const options: SpawnOptions = { ...req.options, env: req.options.env as NodeJS.ProcessEnv };
  const child = spawn(req.command, req.args, options);
  const waiting: ((code: number | null) => void)[] = [];
  let done: number | null | undefined;
  const fire = (code: number | null): void => {
    if (done !== undefined) return;
    done = code ?? -1;
    waiting.forEach((cb) => cb(done as number));
  };
  child.on("exit", fire);
  child.on("error", () => fire(-1));
  return { onExit: (cb) => (done !== undefined ? cb(done) : void waiting.push(cb)), unref: () => child.unref() };
}

const stampOf = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

interface Begun {
  handle: SpawnHandle;
  logFile: string;
  prevStartedAt: string;
  launch: LaunchRecord;
  scrub: (t: string) => string;
  rerun: boolean;
  env: Record<string, string | undefined>;
}

function openLog(dir: string, now: number, word: string): { fd: number; file: string } {
  const file = path.join(dir, `driver.${stampOf(now)}.log`);
  const fd = fs.openSync(file, "wx", 0o600);
  fs.writeSync(fd, `${new Date(now).toISOString()} ${word}\n`);
  return { fd, file };
}

/** What the owner confirmed in the preview: the work list hash and the recorded start it was built from. */
type Confirm = { sha: string; startedAt: string };
type Gated = { run: RunFile; launch: LaunchRecord };

/** The checks every start shares (Resume, plan, Start): listed run state, then the blocker of the mode. Writes nothing. */
function gate(root: string, id: string, opts: ServerOpts | undefined, c: Ctx, mode: "resume" | "start", confirm?: Confirm): Gated | Refused {
  const run = readRun(root, id);
  if (run === null) return refuse("This run has no record of its start, so the console cannot start it again.");
  if (driverAlive(run, c)) return refuse(ALREADY_RUNNING);
  if (earlierProcessAlive(readMarkers(root, id), opts ?? {})) return refuse(mode === "start" ? START_WAIT : RESUME_WAIT);
  if (lockHeldBy(root, id, c)) return refuse(LOCK_HELD);
  if (confirm !== undefined && run.startedAt !== confirm.startedAt) return refuse("This run was started again after the preview. Open the preview again.");
  const blocker = blockerFor(root, id, run, opts ?? {}, c.env, c.now(), true, mode, confirm?.sha);
  return blocker !== null || run.launch === null ? refuse(blocker ?? "The recorded start command is missing.") : { run, launch: run.launch };
}

/** What a run-again start is checked against: the work list hash now and the run file's current `startedAt` (empty when unreadable, so the gate refuses). */
function freshConfirm(root: string, id: string, opts: ServerOpts | undefined, c: Ctx): Confirm {
  const run = readRun(root, id);
  return { sha: run === null ? "" : (currentWorklistSha(root, id, run, opts ?? {}, c.env) ?? ""), startedAt: run?.startedAt ?? "" };
}

/** Everything up to and including the spawn. Synchronous on purpose: no other call can slip in between the checks and the start.
 *  With `sha` (Start) the work list must have exactly that hash; without it (Resume) it must be the one recorded at the start. */
function begin(root: string, id: string, opts: ServerOpts | undefined, c: Ctx, given?: Confirm, rerun?: RerunSpec, startConfirm?: string, shown?: UploadChoice): Begun | ControlOutcome {
  const confirm = rerun === undefined ? given : freshConfirm(root, id, opts, c);
  const g = gate(root, id, opts, c, confirm === undefined ? "resume" : "start", confirm);
  if ("ok" in g) return g;
  const { run } = g;
  const upload = uploadOf(g.launch);
  if (rerun !== undefined && confirm !== undefined && rerun.token !== rerunToken(confirm.sha, confirm.startedAt, rerun.keys, rerun.from, upload)) return refuse(WL_CHANGED_AFTER_PREVIEW);
  if (rerun === undefined && confirm !== undefined && startConfirm !== startToken(confirm.sha, confirm.startedAt, upload)) return refuse(WL_CHANGED_AFTER_PREVIEW);
  if (rerun === undefined && confirm === undefined && !uploadShownMatches(shown, upload)) return refuse(UPLOAD_CHANGED);
  const notAllowed = rerun === undefined ? null : rerunBlocked(root, id, run, rerun);
  if (notAllowed !== null) return refuse(notAllowed);
  if (run.launch === null) return refuse("The recorded start command is missing.");
  const bad = ensureControlDir(root, id);
  if (bad) return refuse(bad);
  const s = loadSecrets(run.launch, opts, c);
  if (!("secrets" in s)) return s;
  const checked = checkedFor(root, id, run, opts ?? {}, c.env);
  if (checked === null) return refuse("The recorded start command is missing.");
  const spec = rerun === undefined ? buildResumeSpec(run.launch, checked) : buildRerunSpec(run.launch, checked, rerun.keys, rerun.from, false);
  return spawnChild(root, id, run.launch, spec, s, opts, c, rerun !== undefined ? "rerun" : confirm === undefined ? "resume" : "start", run.startedAt, rerun !== undefined);
}

type Loaded = { secrets: Record<string, string>; scrub: (t: string) => string };

/** The secrets the recorded start asks for (id secret from the Keychain, GolfAPI key from the console's environment) and the scrub that hides them. */
function loadSecrets(launch: LaunchRecord, opts: ServerOpts | undefined, c: Ctx): Loaded | Refused {
  const secrets: Record<string, string> = {};
  if (launch.secretEnv.includes("PLAYBOOK_ID_SECRET")) {
    const v = (opts?.loadSecret ?? loadIdSecret)();
    if (!v) return refuse("The setting PLAYBOOK_ID_SECRET is not available to the console.");
    secrets.PLAYBOOK_ID_SECRET = v;
  }
  if (launch.secretEnv.includes("GOLFAPI_KEY") && c.env.GOLFAPI_KEY) secrets.GOLFAPI_KEY = c.env.GOLFAPI_KEY;
  const scrub = opts?.scrub ?? ((t: string) => scrubSecret(scrubSecret(t, secrets.PLAYBOOK_ID_SECRET), secrets.GOLFAPI_KEY));
  return { secrets, scrub };
}

/** Open the driver log in state/control and start the child (detached, clean environment). Synchronous: nothing can slip in after the checks. */
function spawnChild(
  root: string, id: string, launch: LaunchRecord, spec: { command: string; args: string[]; cwd: string }, s: Loaded, opts: ServerOpts | undefined, c: Ctx,
  word: string, prevStartedAt: string, rerun: boolean,
): Begun | ControlOutcome {
  let fd: number | null = null;
  try {
    const log = openLog(controlDirOf(root, id), c.now(), word);
    fd = log.fd;
    const req: SpawnRequest = {
      command: spec.command, args: spec.args,
      options: { cwd: spec.cwd, env: childEnv(c.env, launch, s.secrets, uploadOf(launch)), detached: true, stdio: ["ignore", log.fd, log.fd] },
    };
    const handle = (opts?.spawnDetached ?? realSpawn)(req);
    handle.unref();
    return { handle, logFile: log.file, prevStartedAt, launch, scrub: s.scrub, rerun, env: c.env };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return refuse("A start log with this time already exists. Try again in a second.");
    return { ok: false, status: 500, error: "The driver could not be started.", detail: null };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

/** The console's own upload values, to hide in any text from the driver: the drive folder (as given, without trailing slashes, and its real path; never single path pieces), the archive root, its bucket (any length), the whole prefix after the bucket and path pieces, and the AWS profiles (AWS_PROFILE, AWS_DEFAULT_PROFILE; any length).
 *  Never recorded, never shown. Values of 1 to 3 characters are matched as whole tokens only (see redactValues). */
export function consoleHidden(env: Record<string, string | undefined>): string[] {
  const root = env.PLAYBOOK_PUSH_ROOT ?? "";
  const bucket = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/]*)/.exec(root)?.[1] ?? root.split("/")[0];
  const pieces = root.split(/[/:]+/).filter((p) => p.length >= 4);
  const prefix = (/^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/]*(.*)$/.exec(root)?.[1] ?? root.slice(root.indexOf("/") + 1 || root.length)).replace(/^\/+|\/+$/g, "");
  return [root, bucket, ...pieces, prefix, env.AWS_PROFILE ?? "", env.AWS_DEFAULT_PROFILE ?? "", ...driveHidden(env.PLAYBOOK_DRIVE_ROOT ?? "")].filter((v) => v !== "");
}

/** The drive folder as given, without trailing slashes, and its real path: whole-path values only, never single path pieces (they would garble ordinary words). */
function driveHidden(drive: string): string[] {
  const bare = drive.replace(/\/+$/, "");
  let real = "";
  try {
    real = bare === "" ? "" : fs.realpathSync(bare);
  } catch {
    real = "";
  }
  return [drive, bare, real].filter((v) => v !== "/");
}

/** Values of the recorded start command, to hide in any text from the driver. */
function launchValues(l: LaunchRecord): string[] {
  const argvValues = l.argv.flatMap((t) => (t.startsWith("--") ? (t.includes("=") ? [t.slice(t.indexOf("=") + 1)] : []) : [t]));
  return [l.python, l.script, l.cwd, ...argvValues, ...Object.values(l.env)];
}

function readLogTail(file: string): string {
  try {
    const buf = fs.readFileSync(file);
    return buf.subarray(Math.max(0, buf.length - LOG_READ_BYTES)).toString("utf8");
  } catch {
    return "";
  }
}

const USEFUL = (l: string): boolean =>
  l.startsWith("batch refused to start") || l.startsWith("[batch_us]") || l.startsWith("usage:") || l.includes("error:") || l.startsWith("--drive-root refused");

/** The last useful lines of driver output, scrubbed and with ids and recorded values hidden; null when there is none. */
function hiddenDetail(text: string, root: string, id: string, launch: LaunchRecord, scrub: (t: string) => string, env: Record<string, string | undefined>): string | null {
  const lines = text.split("\n").map((l) => l.trim()).filter(USEFUL).slice(-DETAIL_LINES);
  if (lines.length === 0) return null;
  return redactIds(redactValues(scrub(lines.join("\n")), consoleHidden(env)), [...launchValues(launch), ...vendorIdsFor(root, id)]).slice(0, DETAIL_CHARS);
}

function failure(root: string, id: string, b: Begun): ControlOutcome {
  const refusal = driverRefusalText(readLogTail(b.logFile), b.rerun);
  if (refusal !== null) return refuse(refusal);
  const detail = hiddenDetail(readLogTail(b.logFile), root, id, b.launch, b.scrub, b.env);
  if (detail === null) return { ok: false, status: 500, error: NO_DETAIL, detail: null };
  return { ok: false, status: 500, error: "The driver ended right after starting.", detail };
}

/**
 * Wait for the new start to show in run.json (a new startedAt and a live pid), the child to end, or about 8 s.
 * A child that ends with code 0 after a new startedAt appeared counts as started (a short run can finish between
 * two polls); any other exit is a failure.
 */
async function waitForStart(root: string, id: string, b: Begun, opts: ServerOpts | undefined, c: Ctx): Promise<ControlOutcome> {
  let exit: number | null | undefined;
  b.handle.onExit((code) => void (exit = code ?? -1));
  const sleep = opts?.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let i = 0; i < POLL_TRIES; i++) {
    const run = readRun(root, id);
    const fresh = run !== null && run.startedAt !== b.prevStartedAt;
    if (fresh && driverAlive(run, c)) return { ok: true, phase: "running", note: "Started. The board updates in a few seconds." };
    if (exit !== undefined) return fresh && exit === 0 ? { ok: true, phase: "running", note: "The driver ran and ended." } : failure(root, id, b);
    await sleep(POLL_MS);
  }
  return { ok: true, phase: "paused", note: "Still starting. The board updates when the driver is up." };
}

/** Start the driver from the recorded start command. One call per run at a time. */
async function launchRun(root: string, id: string, opts: ServerOpts | undefined, confirm?: Confirm, rerun?: RerunSpec, startConfirm?: string, shown?: UploadChoice): Promise<ControlOutcome> {
  if (!isListed(root, id, opts)) return NOT_FOUND;
  const key = `${root}\0${id}`;
  const busy = inFlight();
  if (busy.has(key)) return refuse("A start of this run is already in progress.");
  const list = worklistRealPath(readRun(root, id));
  if (list !== null && addInProgress(list)) return refuse(ADDING);
  busy.add(key);
  const release = list === null ? () => undefined : beginStart(list);
  try {
    const c = ctxOf(opts);
    const begun = begin(root, id, opts, c, confirm, rerun, startConfirm, shown);
    if (!("handle" in begun)) return begun;
    const out = await waitForStart(root, id, begun, opts, c);
    forgetBlocker(root, id);
    return out;
  } finally {
    busy.delete(key);
    release();
  }
}

/** Start a stopped run again from its recorded start command (the work list must be unchanged).
 *  `shown` is the upload choice the page showed; it must equal the recorded start's now (no `shown` only passes for a run without upload). */
export const resumeRun = (root: string, id: string, opts?: ServerOpts, shown?: UploadChoice): Promise<ControlOutcome> =>
  launchRun(root, id, opts, undefined, undefined, undefined, shown);

/** Start the run with a possibly changed work list, only when its hash now is `sha` and the recorded start is still `startedAt` (both from the plan the owner saw). */
export const startRun = (root: string, id: string, sha: string, startedAt: string, token: string, opts?: ServerOpts): Promise<ControlOutcome> =>
  launchRun(root, id, opts, { sha, startedAt }, undefined, token);

/** Run the chosen finished courses again from one step, only when `token` (from the check the owner saw) matches these keys and step, the work list hash now and the run's current `startedAt`. */
export const rerunStart = (root: string, id: string, keys: string[], from: string, token: string, opts?: ServerOpts): Promise<ControlOutcome> =>
  launchRun(root, id, opts, undefined, { keys, from, token });

/** Start the driver of a NEW run folder (state/control already made and checked by the caller) from a composed, checked start.
 *  The same spawn, environment and wait as Start: a driver that ends with an error is a failure; a run file that is not there yet
 *  answers ok with the "Still starting" note (phase "paused"). The caller holds the one-at-a-time guard. */
export async function launchNewRun(root: string, id: string, launch: LaunchRecord, checked: CheckedPaths, opts?: ServerOpts): Promise<ControlOutcome> {
  const c = ctxOf(opts);
  const s = loadSecrets(launch, opts, c);
  if (!("secrets" in s)) return s;
  const begun = spawnChild(root, id, launch, buildResumeSpec(launch, checked), s, opts, c, "start", "", false);
  if (!("handle" in begun)) return begun;
  const out = await waitForStart(root, id, begun, opts, c);
  forgetBlocker(root, id);
  return out;
}

// ---- plan -------------------------------------------------------------------------------------

const PLAN_TIMEOUT_MS = 30_000;
const PLAN_MAX_BYTES = 4 * 1024 * 1024;
const NO_PREVIEW = "The pipeline code on this Mac does not have the list preview yet.";
const planFail = (error: string, detail: string | null = null): Refused => ({ ok: false, status: 500, error, detail });

function realRunPlan(req: PlanRequest): PlanResult {
  const r = spawnSync(req.command, req.args, {
    cwd: req.options.cwd, env: req.options.env as NodeJS.ProcessEnv, timeout: req.options.timeoutMs, maxBuffer: req.options.maxBuffer,
    killSignal: "SIGKILL", encoding: "utf8", shell: false, stdio: ["ignore", "pipe", "pipe"],
  });
  const code = (r.error as NodeJS.ErrnoException | undefined)?.code;
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", timedOut: code === "ETIMEDOUT", overflow: code === "ENOBUFS" };
}

/** The failure of a plan child, or null when it ended well (exit 0, in time, within the cap). Stderr is shown only through hiddenDetail. */
function planFailure(res: PlanResult, root: string, id: string, launch: LaunchRecord, opts: ServerOpts | undefined, env: Record<string, string | undefined>, rerun = false): Refused | null {
  if (res.timedOut) return planFail("The list preview took longer than 30 seconds.");
  if (res.overflow) return planFail("The list preview printed too much output.");
  if (res.code === 0) return null;
  const refusal = res.code === 1 || res.code === 2 ? driverRefusalText(`${res.stderr}\n${res.stdout}`, rerun) : null;
  if (refusal !== null) return refuse(refusal);
  if (/unrecognized arguments/.test(res.stderr)) return planFail(rerun ? NO_RERUN_YET : NO_PREVIEW);
  return planFail("The list preview failed.", hiddenDetail(res.stderr, root, id, launch, opts?.scrub ?? ((t) => t), env));
}

/** What a start would run now: the driver's `--plan` answer, checked and joined with the run's ledger. Writes nothing. */
export const planRun = (root: string, id: string, opts?: ServerOpts): PlanOutcome => planOnce(root, id, opts);

/** What running the chosen finished courses again from one step would do: the driver's `--plan` answer for them. Writes nothing. */
export const rerunPlan = (root: string, id: string, keys: string[], from: string, opts?: ServerOpts): PlanOutcome => planOnce(root, id, opts, { keys, from });

function planOnce(root: string, id: string, opts: ServerOpts | undefined, rerun?: RerunSpec): PlanOutcome {
  if (!isListed(root, id, opts)) return NOT_FOUND;
  const key = `${root}\0${id}`;
  const busy = planInFlight();
  if (busy.has(key)) return refuse("A preview for this run is already being read.");
  busy.add(key);
  try {
    return planGated(root, id, opts, rerun);
  } finally {
    busy.delete(key);
  }
}

function planInFlight(): Set<string> {
  const g = globalThis as { __pipelinePlanInFlight?: Set<string> };
  return (g.__pipelinePlanInFlight ??= new Set<string>());
}

/** The environment of the plan child: the clean child environment without any AWS value and without secrets; no bytecode written. */
export function planEnv(env: Record<string, string | undefined>, launch: LaunchRecord, upload: UploadChoice = { on: false, removeLocal: false }): Record<string, string> {
  const out = Object.fromEntries(Object.entries(childEnv(env, launch, {}, upload)).filter(([n]) => !n.startsWith("AWS_")));
  return { ...out, PYTHONDONTWRITEBYTECODE: "1" };
}

function planGated(root: string, id: string, opts: ServerOpts | undefined, rerun?: RerunSpec): PlanOutcome {
  const c = ctxOf(opts);
  const g = gate(root, id, opts, c, "start");
  if ("ok" in g) return g;
  const notAllowed = rerun === undefined ? null : rerunBlocked(root, id, g.run, rerun);
  if (notAllowed !== null) return refuse(notAllowed);
  const checked = checkedFor(root, id, g.run, opts ?? {}, c.env);
  if (checked === null) return refuse("The recorded start command is missing.");
  const spec = rerun === undefined ? buildPlanSpec(g.launch, checked) : buildRerunSpec(g.launch, checked, rerun.keys, rerun.from, true);
  const options = { cwd: spec.cwd, env: planEnv(c.env, g.launch, uploadOf(g.launch)), timeoutMs: PLAN_TIMEOUT_MS, maxBuffer: PLAN_MAX_BYTES };
  const res = (opts?.runPlan ?? realRunPlan)({ command: spec.command, args: spec.args, options });
  const failed = planFailure(res, root, id, g.launch, opts, c.env, rerun !== undefined);
  if (failed) return failed;
  const plan = parsePlanLine(res.stdout);
  if (plan === null) {
    const several = res.stdout.split("\n").filter((l) => l.trim() !== "").length > 1;
    return planFail("The list preview gave an answer the console cannot read.", several ? "The preview printed more than a preview should. Check the board: if a run started, it shows there." : null);
  }
  if (plan.sha !== currentWorklistSha(root, id, g.run, opts ?? {}, c.env)) return planFail("The preview does not match the work list file. Open the preview again.");
  if (rerun !== undefined && (plan.rerun?.from !== rerun.from || plan.toRun.some((e) => !rerun.keys.includes(e.key)))) return planFail("The list preview gave an answer the console cannot read.");
  const markerKeys = new Set(readMarkers(root, id).map((m) => m.key));
  const answer = toPlanResponse(id, g.run.startedAt, plan, readLedger(ledgerPath(root, id)).rows, markerKeys, uploadOf(g.launch));
  return { ok: true, plan: rerun === undefined ? { ...answer, token: startToken(plan.sha, g.run.startedAt, uploadOf(g.launch)) } : { ...answer, token: rerunToken(plan.sha, g.run.startedAt, rerun.keys, rerun.from, uploadOf(g.launch)) } };
}
