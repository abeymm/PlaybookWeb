// newRun.ts — pure rules of "New run": the name rules, the composed start (a copy of a template run's recorded start with
// three values changed), the check token and the plain facts of a template. No fs, no process.
// Sentences name a rule and never carry a value, a path or an id.

import crypto from "node:crypto";
import { DRIVER_VALUE, parseLaunchArgv, REMOVE_WITHOUT_UPLOAD, STAGES, UPLOAD_OR_DRIVE, VALUE_RULES } from "./control";
import { isValidRunId } from "./paths";
import type { LaunchRecord, RunFile } from "./runfile";
import { oneObject } from "./worklistTool";

/** The folder beside the run folders that holds the new run's work list. */
export const PRIVATE_FOLDER = "private";
export const MAX_SEGMENT = 64;
/** Names that could collide at run or folder level, compared in lower case:
 *  state (a run's own state folder), runs (a run's per-course folder), logs (a run's log folder), private (the work list folder beside the runs). */
export const RESERVED_NAMES: readonly string[] = ["state", "runs", "logs", PRIVATE_FOLDER];

export const NO_TEMPLATE = "That run has no usable start record, so its settings cannot be copied.";
export const TOO_OLD = "That run's pipeline code is too old to make a new run.";
export const NOT_EMPTY = "A work list with this name already exists and is not empty.";
export const TOOL_FAILED = "The console could not make the work list for this run.";
export const LIST_EXISTS = "A work list with this name already exists.";
export const ADD_UNUSABLE = "That run's settings cannot be used with Add courses, so they cannot be copied.";
export const ROOT_LINKED = "The runs folder setting points through a link. New run needs the real folder path.";
export const STALE_CHECK = "Something changed since the check. Check again.";
export const STILL_STARTING = "A start of this run is still in progress. Wait a minute, then look at the run list.";

/** A sentence when `v` is not allowed as a run name or folder name, else null. */
export function segmentProblem(v: unknown, what: "name" | "folder"): string | null {
  if (typeof v !== "string" || v.includes("/") || v.length > MAX_SEGMENT || !isValidRunId(v)) {
    return `The ${what} must start with a letter or a digit and use only letters, digits, dots, dashes and underscores, up to ${MAX_SEGMENT} characters.`;
  }
  return RESERVED_NAMES.includes(v.toLowerCase()) ? `That ${what} is used by the console inside run folders. Choose another.` : null;
}

/** A sentence when `n` is not a whole number the launch rule allows for --workers, else null. */
export function workersProblem(n: unknown): string | null {
  return typeof n === "number" && Number.isInteger(n) && VALUE_RULES["--workers"](String(n)) ? null : "The number of workers is outside the allowed range.";
}

export const newRunIdOf = (folder: string, name: string): string => (folder === "" ? name : `${folder}/${name}`);

// ---- the composed start -----------------------------------------------------------------------

export interface NewRunValues {
  outRoot: string;
  worklist: string;
  workers: number;
  /** The form's choice: a bare --push-root. Whatever the template had, the new argv carries exactly this. */
  upload: boolean;
  /** The form's choice: --delete-local-after-push (needs `upload`). */
  removeLocal: boolean;
  /** The form's choice: a bare --drive-root with --delete-local-after-push. Never together with `upload` or `removeLocal`. */
  drive?: boolean;
}

const DROPPED = new Set(["--limit", "--shards", "--push-root", "--drive-root", "--delete-local-after-push"]);

/**
 * The template's recorded start with `--out-root`, `--worklist` and `--workers` set, `--limit` and `--shards` removed, and the upload flags
 * (bare `--push-root`, `--delete-local-after-push`) replaced by exactly what the form chose.
 * The argv is checked by the launch parser first (its sentence comes back for a start it refuses); a flag the template lacks is added
 * to the driver part. Everything else, including the part after `--`, is copied untouched.
 */
export function composeLaunch(l: LaunchRecord, to: NewRunValues): LaunchRecord | string {
  if (to.drive === true && (to.upload || to.removeLocal)) return UPLOAD_OR_DRIVE;
  if (to.removeLocal && !to.upload) return REMOVE_WITHOUT_UPLOAD;
  const parsed = parseLaunchArgv(l.argv);
  if (typeof parsed === "string") return parsed;
  const cut = l.argv.indexOf("--");
  const head = cut < 0 ? l.argv : l.argv.slice(0, cut);
  const set = new Map([["--out-root", to.outRoot], ["--worklist", to.worklist], ["--workers", String(to.workers)]]);
  const done = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < head.length; i++) {
    const tok = head[i];
    const eq = tok.indexOf("=");
    const name = eq < 0 ? tok : tok.slice(0, eq);
    const valueFlag = DRIVER_VALUE.has(name);
    const takesNext = valueFlag && eq < 0;
    const value = takesNext ? head[i + 1] : null;
    if (DROPPED.has(name)) {
      if (takesNext) i++;
    } else if (set.has(name)) {
      done.add(name);
      out.push(...(eq < 0 ? [name, set.get(name) as string] : [`${name}=${set.get(name)}`]));
      if (takesNext) i++;
    } else {
      out.push(tok);
      if (takesNext && value !== null) {
        out.push(value);
        i++;
      }
    }
  }
  for (const [name, v] of set) if (!done.has(name)) out.push(name, v);
  if (to.upload) out.push("--push-root");
  if (to.drive === true) out.push("--drive-root");
  if (to.removeLocal || to.drive === true) out.push("--delete-local-after-push"); // a move always removes the local folder after the verified copy
  return { ...l, argv: [...out, ...(cut < 0 ? [] : l.argv.slice(cut))], env: { ...l.env }, secretEnv: [...l.secretEnv] };
}

// ---- the check token --------------------------------------------------------------------------

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object" && v !== null) {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v);
}

const sha256 = (text: string): string => crypto.createHash("sha256").update(text).digest("hex");

/** What a check confirms: SHA-256 hex over the template run id, its `startedAt`, the hash of its parsed start, the new run id, the workers
 *  and the two upload choices (a check made with one choice cannot create a run with another). */
export function newRunToken(templateId: string, startedAt: string, launch: LaunchRecord, newId: string, workers: number, upload: boolean, removeLocal: boolean, drive = false): string {
  return sha256(JSON.stringify([templateId, startedAt, sha256(canonical(launch)), newId, workers, upload, removeLocal, drive]));
}

// ---- plain facts of the template ----------------------------------------------------------------

export interface TemplateSettings {
  /** The effective steps in the run's step order: the validated --stages plus a step switched on by its own flag. */
  steps: string[];
  timeoutMin: number | null;
  pictureYear: string | null;
  notCopied: ("limit" | "shards")[];
}

const unique = (xs: string[]): string[] => xs.filter((x, i) => xs.indexOf(x) === i);

/** The steps, optional steps, time limit, picture year and the filters a new run does not copy, from a launch that passed the checks. Known step names only. */
export function describeSettings(run: RunFile, l: LaunchRecord): TemplateSettings {
  const parsed = parseLaunchArgv(l.argv);
  const driver = typeof parsed === "string" ? new Map<string, string | true>() : parsed.driver;
  const arg = driver.get("--stages");
  const on = new Set((typeof arg === "string" ? arg.split(",") : run.defaultStages).filter((s) => STAGES.has(s)));
  if (driver.has("--cutout")) on.add("cutout");
  const steps = unique([...run.stageOrder.filter((s) => STAGES.has(s)), ...on]).filter((s) => on.has(s));
  const timeout = driver.get("--timeout-min");
  const year = l.env.CLOUD_SOURCES_NAIP_YEAR;
  return {
    steps, timeoutMin: typeof timeout === "string" ? Number(timeout) : null,
    pictureYear: year !== undefined && /^\d{4}$/.test(year) ? year : null,
    notCopied: (["limit", "shards"] as const).filter((n) => driver.has(`--${n}`)),
  };
}

// ---- the list tool's answer ---------------------------------------------------------------------

const REFUSED_PREFIX = "worklist_tool refused: ";
const NOT_EMPTY_REASON = "work list already exists and is not empty";

/** The fixed sentence for a finished `create` child, or null when it ended well (exit 0 and one valid line). The tool's own text is never passed on.
 *  `retry`: the run folder is a leftover of a failed create, the only case where the tool may reuse an existing (empty) list. */
export function createToolSentence(r: { code: number | null; stdout: string; stderr: string; timedOut: boolean; overflow: boolean }, retry: boolean): string | null {
  if (r.timedOut || r.overflow) return TOOL_FAILED;
  if (r.code === 0) {
    const v = oneObject(r.stdout);
    if (v === null || typeof v.created !== "boolean" || typeof v.reused !== "boolean" || v.rows !== 0) return TOOL_FAILED;
    return v.reused && !retry ? LIST_EXISTS : null;
  }
  if (r.code !== 2) return TOOL_FAILED;
  if (r.stderr.includes("invalid choice")) return TOO_OLD;
  const reason = r.stderr.split("\n").find((l) => l.startsWith(REFUSED_PREFIX))?.slice(REFUSED_PREFIX.length).trim();
  return reason === NOT_EMPTY_REASON ? NOT_EMPTY : TOOL_FAILED;
}
