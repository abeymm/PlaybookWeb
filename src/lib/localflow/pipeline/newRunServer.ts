// newRunServer.ts — SERVER-ONLY: "New run". A new run COPIES the validated recorded start of an existing run (the template) and changes
// the out-root, the work list, the workers (and drops --limit and --shards). The list is made by the Python list tool; the driver is
// started by controlServer's own spawn. Only fixed sentences, the new run id and validated numbers leave this file: no path, no
// command text, no model name, no vendor id. Nothing is ever deleted.

import fs from "node:fs";
import path from "node:path";
import { DRIVE_NOT_ATTACHED, driveState, NO_DRIVE_ROOT, NO_PUSH_ROOT, pushRootSet, REMOVE_WITHOUT_UPLOAD, startBlocker, UPLOAD_OR_DRIVE, uploadOf, type ControlFacts, type DriveState, type UploadChoice } from "./control";
import { blockerFor, buildFacts, checkedFor, isDirectory, lockHeldBy, realOrNull, toolFactsFor, type PlanRequest, type PlanResult } from "./controlFacts";
import { isListed, launchNewRun, planEnv } from "./controlServer";
import {
  ADD_UNUSABLE, composeLaunch, createToolSentence, describeSettings, newRunIdOf, newRunToken, NO_TEMPLATE, PRIVATE_FOLDER, ROOT_LINKED, segmentProblem, STALE_CHECK,
  STILL_STARTING, TOOL_FAILED, workersProblem,
} from "./newRun";
import { lstatOrNull } from "./lstatOrNull";
import { ctxOf, forgetRunList, isRunFolder, readRun, type Ctx, type ServerOpts } from "./server";
import type { NewRunPlan } from "./types";
import { MAX_BYTES, runToolChild } from "./worklistServer";
import { NO_TOOL, toolPathOf } from "./worklistTool";
import type { LaunchRecord, RunFile } from "./runfile";

type Refused = { ok: false; status: 400 | 404 | 409 | 500; error: string; detail: string | null };
export type NewRunPlanOutcome = { ok: true; plan: NewRunPlan } | Refused;
export type NewRunCreateOutcome = { ok: true; run: string; note?: string } | Refused;
export interface NewRunInput {
  template: string;
  name: string;
  folder: string;
  workers: number;
  /** The form's two upload boxes (bare --push-root, --delete-local-after-push). */
  upload: boolean;
  removeLocal: boolean;
  /** The form's drive box (bare --drive-root plus --delete-local-after-push). Never together with the two boxes above. Absent means false. */
  drive?: boolean;
}

const refuse = (status: Refused["status"], error: string): Refused => ({ ok: false, status, error, detail: null });
const NOT_FOUND = refuse(404, "no such run");
const ROOT_UNREADABLE = "The runs folder cannot be read.";
const FOLDER_BAD = "The folder is not a plain folder, so a run cannot be made in it.";
const IN_RUN = "A run cannot be made inside another run.";
const PRIVATE_BAD = "The folder for work lists is not a plain folder.";
const LIST_BAD = "A work list with this name is not a plain file.";
const EXISTS = "A run or folder with that name already exists.";
const LINKED = "A folder of the new run is a link, so the console will not use it.";
const BUSY = "A new run is already being made. Try again in a moment.";
const CREATE_TIMEOUT_MS = 20_000;
/** A stand-in hash for a work list that does not exist yet (the plan checks everything else). */
const FUTURE_LIST_SHA = "0".repeat(64);

const NOISE = ".DS_Store";
const DRIVER_LOG = /^driver\..+\.log$/;
/** A driver log this young may still belong to a start in progress. */
const YOUNG_MS = 120_000;
const entries = (dir: string): string[] => fs.readdirSync(dir).filter((n) => n !== NOISE);

/**
 * Whether a folder is the leftover of a failed create: nothing but state/; state/ holds at most control/ (files only) and lock.json.
 * lock.json counts only when state/control holds a driver log and it is not older than the oldest such log (a console start wrote it, nothing was
 * planted before it). model-weights.json is never allowed (times can be set by anyone). "busy": a driver log is younger than 2 minutes (a start may still be in progress).
 */
function leftoverState(dir: string, now: number): "yes" | "busy" | "no" {
  try {
    const state = path.join(dir, "state");
    if (entries(dir).join() !== "state" || lstatOrNull(state)?.isDirectory() !== true) return "no";
    const logs: number[] = [];
    const written: number[] = [];
    for (const n of entries(state)) {
      const st = lstatOrNull(path.join(state, n));
      if (n === "control") {
        if (st?.isDirectory() !== true) return "no";
        for (const f of entries(path.join(state, n))) {
          const fst = lstatOrNull(path.join(state, n, f));
          if (fst?.isFile() !== true) return "no";
          if (DRIVER_LOG.test(f)) logs.push(fst.mtimeMs);
        }
      } else if (n === "lock.json" && st?.isFile() === true) {
        written.push(st.mtimeMs);
      } else {
        return "no";
      }
    }
    if (written.length > 0 && (logs.length === 0 || written.some((m) => m < Math.min(...logs)))) return "no";
    return logs.some((m) => now - m < YOUNG_MS) ? "busy" : "yes";
  } catch {
    return "no";
  }
}

/** The sentence when the folder, the work list folder, the list name or the target breaks a rule; else whether the target is a leftover to use again. */
function placeProblem(realRoot: string, folder: string, name: string, lockHeld: () => boolean, now: number): { retry: boolean } | string {
  const folderDir = folder === "" ? realRoot : path.join(realRoot, folder);
  if (folder !== "") {
    const st = lstatOrNull(folderDir);
    if (st !== null) {
      if (!st.isDirectory()) return FOLDER_BAD;
      if (isRunFolder(folderDir) || lstatOrNull(path.join(folderDir, "state")) !== null) return IN_RUN;
    }
  }
  const privSt = lstatOrNull(path.join(folderDir, PRIVATE_FOLDER));
  if (privSt !== null && !privSt.isDirectory()) return PRIVATE_BAD;
  const listSt = lstatOrNull(path.join(folderDir, PRIVATE_FOLDER, `worklist-${name}.csv`));
  if (listSt !== null && !listSt.isFile()) return LIST_BAD;
  const target = lstatOrNull(path.join(folderDir, name));
  if (target === null) return { retry: false };
  const left = target.isDirectory() ? leftoverState(path.join(folderDir, name), now) : "no";
  if (left === "no") return EXISTS;
  return left === "busy" || lockHeld() ? STILL_STARTING : { retry: true };
}

interface Prepared {
  plan: NewRunPlan;
  template: RunFile;
  composed: LaunchRecord;
  realRoot: string;
  newFolder: string;
  newList: string;
  /** The place checks again (the tool call and the waiting happen between the plan and the writes). */
  place: () => { retry: boolean } | string;
  /** The launch check of the composed start for the new folder; `listExists` false checks everything but the list file itself. */
  check: (listExists: boolean) => string | null;
}

/** The template run, or the sentence why its settings cannot be copied. `fresh` reads the start blocker anew (create); the plan may use the cached one. */
function templateProblem(root: string, id: string, opts: ServerOpts | undefined, c: Ctx, fresh: boolean): RunFile | string {
  const run = readRun(root, id);
  if (run === null || run.launch === null) return NO_TEMPLATE;
  let blocked = blockerFor(root, id, run, opts ?? {}, c.env, c.now(), fresh, "start");
  // "Upload is not set up" and "the drive is not ready" do not stop a copy: composeLaunch replaces the upload flags with the form's choice. Every other check still runs.
  // The stand-in values below exist only for this one check; they are never passed on.
  if (blocked === NO_PUSH_ROOT || blocked === NO_DRIVE_ROOT || blocked === DRIVE_NOT_ATTACHED) {
    blocked = blockerFor(root, id, run, { ...(opts ?? {}), driveDirExists: () => true }, { ...c.env, PLAYBOOK_PUSH_ROOT: "set", PLAYBOOK_DRIVE_ROOT: "/set" }, c.now(), true, "start");
  }
  if (blocked !== null) return blocked;
  const tool = toolFactsFor(root, id, run, opts ?? {}, c.env);
  return typeof tool === "string" || tool.ownColumns ? ADD_UNUSABLE : run;
}

function futureFacts(base: ControlFacts, newFolder: string, newList: string, listExists: boolean): ControlFacts {
  const virtual = (p: string): boolean => p === newFolder || (!listExists && p === newList);
  return {
    ...base, runDir: newFolder, exists: (p) => virtual(p) || base.exists(p), realpath: (p) => (virtual(p) ? p : base.realpath(p)),
    worklistSha256: (p) => (!listExists && p === newList ? FUTURE_LIST_SHA : base.worklistSha256(p)),
  };
}

/** Every check of a new run, writes nothing. */
function prepare(root: string, input: NewRunInput, opts: ServerOpts | undefined, fresh: boolean): Prepared | Refused {
  const bad = segmentProblem(input.name, "name") ?? (input.folder === "" ? null : segmentProblem(input.folder, "folder")) ?? workersProblem(input.workers)
    ?? (input.drive === true && (input.upload || input.removeLocal) ? UPLOAD_OR_DRIVE : null)
    ?? (input.removeLocal && !input.upload ? REMOVE_WITHOUT_UPLOAD : null);
  if (bad !== null) return refuse(400, bad);
  if (!isListed(root, input.template, opts)) return NOT_FOUND;
  const c = ctxOf(opts);
  const template = templateProblem(root, input.template, opts, c, fresh);
  if (typeof template === "string" || template.launch === null) return refuse(409, typeof template === "string" ? template : NO_TEMPLATE);
  const realRoot = realOrNull(root);
  if (realRoot === null) return refuse(500, ROOT_UNREADABLE);
  if (realRoot !== path.resolve(root)) return refuse(409, ROOT_LINKED);
  const newId = newRunIdOf(input.folder, input.name);
  const place = (): { retry: boolean } | string => placeProblem(realRoot, input.folder, input.name, () => lockHeldBy(root, newId, c), c.now());
  const placed = place();
  if (typeof placed === "string") return refuse(409, placed);
  const newFolder = path.join(realRoot, ...(input.folder === "" ? [] : [input.folder]), input.name);
  const newList = path.join(realRoot, ...(input.folder === "" ? [] : [input.folder]), PRIVATE_FOLDER, `worklist-${input.name}.csv`);
  const composed = composeLaunch(template.launch, { outRoot: newFolder, worklist: newList, workers: input.workers, upload: input.upload, removeLocal: input.removeLocal, drive: input.drive === true });
  if (typeof composed === "string") return refuse(409, composed);
  const check = (listExists: boolean): string | null =>
    startBlocker({ ...template, launch: composed }, futureFacts(buildFacts(root, input.template, opts ?? {}, c.env, true), newFolder, newList, listExists));
  const blocked = check(false);
  if (blocked !== null) return refuse(409, blocked);
  return { plan: planOf(realRoot, input, newId, template, placed.retry), template, composed, realRoot, newFolder, newList, place, check };
}

function planOf(realRoot: string, input: NewRunInput, newId: string, template: RunFile, retry: boolean): NewRunPlan {
  const launch = template.launch as LaunchRecord;
  const s = describeSettings(template, launch);
  let freeGiB: number | null = null;
  try {
    const st = fs.statfsSync(realRoot);
    freeGiB = Math.round((st.bavail * st.bsize) / 2 ** 30 * 10) / 10;
  } catch {
    freeGiB = null;
  }
  return {
    ok: true, run: newId, steps: s.steps, workers: input.workers, timeoutMin: s.timeoutMin, pictureYear: s.pictureYear,
    notCopied: s.notCopied, freeGiB, retry,
    upload: input.drive === true ? { on: true, removeLocal: true, drive: true } : { on: input.upload, removeLocal: input.removeLocal },
    token: newRunToken(input.template, template.startedAt, launch, newId, input.workers, input.upload, input.removeLocal, input.drive === true),
  };
}

/** True when the recorded start of this run passes the launch check and Add courses can work with a copy of it, so a new run may copy its settings (cached with the board's blockers). */
export function templateUsable(root: string, id: string, opts?: ServerOpts): boolean {
  return typeof templateProblem(root, id, opts, ctxOf(opts), false) !== "string";
}

/** What the recorded start of a run says about upload (off for a run with no usable record). Only two booleans leave. */
export function templateUpload(root: string, id: string): UploadChoice {
  const launch = readRun(root, id)?.launch ?? null;
  return launch === null ? { on: false, removeLocal: false } : uploadOf(launch);
}

/** True when the console's own environment has an archive root. Only this boolean leaves the server. */
export const uploadReady = (opts?: ServerOpts): boolean => pushRootSet(ctxOf(opts).env);

/** The drive folder of the console's own environment, by one `stat`: ready, unset (no absolute folder set) or missing (not attached). Never the folder itself. */
export const driveStatus = (opts?: ServerOpts): DriveState => driveState(ctxOf(opts).env, opts?.driveDirExists ?? isDirectory);

/** True when the drive folder is set and is an existing directory. Only this boolean leaves the server. */
export const driveReady = (opts?: ServerOpts): boolean => driveStatus(opts) === "ready";

/** Why the drive is not ready ("unset", "missing" or "invalid"); null when it is. */
export const driveReason = (opts?: ServerOpts): "unset" | "missing" | "invalid" | null => {
  const s = driveStatus(opts);
  return s === "ready" ? null : s;
};

/** The "Check" step: all the checks of a new run and what it would do. Writes nothing. */
export function planNewRun(root: string, input: NewRunInput, opts?: ServerOpts): NewRunPlanOutcome {
  const p = prepare(root, input, opts, false);
  return "plan" in p ? { ok: true, plan: p.plan } : p;
}

function inFlight(): Set<string> {
  const g = globalThis as { __pipelineNewRunInFlight?: Set<string> };
  return (g.__pipelineNewRunInFlight ??= new Set<string>());
}

/** The folders of the new run must be real folders inside the root, none a link. */
function realChain(realRoot: string, target: string): boolean {
  const rel = path.relative(realRoot, target);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  let cur = realRoot;
  for (const seg of rel.split(path.sep)) {
    cur = path.join(cur, seg);
    if (lstatOrNull(cur)?.isDirectory() !== true) return false;
  }
  return realOrNull(target) === target;
}

async function runCreateTool(opts: ServerOpts | undefined, req: PlanRequest): Promise<PlanResult | null> {
  try {
    return await (opts?.runTool ?? runToolChild)(req);
  } catch {
    return null;
  }
}

/** Make the list, the control folder and the driver of a new run, only when `token` is the one the check gave. One create at a time. */
export async function createNewRun(root: string, input: NewRunInput & { token: string }, opts?: ServerOpts): Promise<NewRunCreateOutcome> {
  const busy = inFlight();
  if (busy.has(root)) return refuse(409, BUSY);
  busy.add(root);
  try {
    return await createGated(root, input, opts);
  } finally {
    busy.delete(root);
  }
}

async function createGated(root: string, input: NewRunInput & { token: string }, opts: ServerOpts | undefined): Promise<NewRunCreateOutcome> {
  const p = prepare(root, input, opts, true);
  if (!("plan" in p)) return p;
  if (input.token !== p.plan.token) return refuse(409, STALE_CHECK);
  const c = ctxOf(opts);
  const template = p.template;
  const checked = template.launch === null ? null : checkedFor(root, input.template, template, opts ?? {}, c.env);
  if (checked === null || template.launch === null) return refuse(409, "The recorded start command is missing.");
  const tool = toolPathOf(checked);
  if (lstatOrNull(tool)?.isFile() !== true) return refuse(409, NO_TOOL);
  const req: PlanRequest = {
    command: checked.python, args: ["-B", "-u", tool, "create", "--worklist", p.newList],
    options: { cwd: checked.cwd, env: planEnv(c.env, template.launch), timeoutMs: CREATE_TIMEOUT_MS, maxBuffer: MAX_BYTES },
  };
  const res = await runCreateTool(opts, req);
  const sentence = res === null ? TOOL_FAILED : createToolSentence(res, p.plan.retry);
  if (sentence !== null) return refuse(409, sentence);
  if (!realChain(p.realRoot, path.dirname(p.newList)) || realOrNull(p.newList) !== p.newList) return refuse(409, LINKED);
  const blocked = p.check(true);
  if (blocked !== null) return refuse(409, blocked);
  const again = p.place();
  if (typeof again === "string") return refuse(409, again);
  if (again.retry !== p.plan.retry) return refuse(409, STALE_CHECK);
  const control = path.join(p.newFolder, "state", "control");
  try {
    fs.mkdirSync(control, { recursive: true });
  } catch {
    return refuse(500, "The control folder of the new run could not be made.");
  }
  if (!realChain(p.realRoot, control)) return refuse(409, LINKED);
  const launched = await launchNewRun(root, p.plan.run, p.composed, checked, opts);
  forgetRunList(root);
  if (launched.ok) return launched.phase === "paused" ? { ok: true, run: p.plan.run, note: launched.note ?? "Still starting." } : { ok: true, run: p.plan.run };
  return { ok: false, status: launched.status === 404 ? 500 : launched.status, error: launched.error, detail: launched.detail };
}
