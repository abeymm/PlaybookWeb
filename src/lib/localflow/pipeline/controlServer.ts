// controlServer.ts — SERVER-ONLY: the only code of the pipeline console that writes. Stop writes state/control/stop.json;
// Resume starts the driver again from the recorded start command after control.ts has checked it.
// The recorded start command (paths, argv, env) never appears in an answer: only fixed sentences and a scrubbed log tail.

import { spawn, type SpawnOptions } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { scrubSecret } from "@/lib/localflow/book";
import { loadIdSecret } from "@/lib/localflow/bookServer";
import { buildResumeSpec, childEnv, RESUME_WAIT } from "./control";
import { blockerFor, checkedFor, earlierProcessAlive, controlDirOf, forgetBlocker, pauseWaiting, stopWaiting, type SpawnHandle, type SpawnRequest } from "./controlFacts";
import { isValidRunId, stateDir } from "./paths";
import { redactIds } from "./redact";
import type { LaunchRecord } from "./runfile";
import { ctxOf, driverAlive, listRuns, readMarkers, readRun, vendorIdsFor, type Ctx, type ServerOpts } from "./server";
import type { RunPhase } from "./types";

export type { SpawnRequest, SpawnHandle } from "./controlFacts";

export type ControlOutcome =
  | { ok: true; phase: RunPhase; note: string | null }
  | { ok: false; status: 404 | 409 | 500; error: string; detail: string | null };

const refuse = (error: string): ControlOutcome => ({ ok: false, status: 409, error, detail: null });
const NOT_FOUND: ControlOutcome = { ok: false, status: 404, error: "no such run", detail: null };
const OLD_DRIVER = "This run was started by older driver code. Stop it in its terminal with Ctrl-C.";
const NO_PAUSE = "This run was started by driver code that has no pause. Stop is available.";
const CONTROL_LINK = "The control folder is a link, so the console will not write there.";

const isListed = (root: string, id: string, o?: ServerOpts): boolean => isValidRunId(id) && listRuns(root, o).some((r) => r.id === id);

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

function lockHeldHere(root: string, id: string, c: Ctx): boolean {
  try {
    const file = path.join(stateDir(root, id), "lock.json");
    if (!fs.lstatSync(file).isFile()) return false;
    const v = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: unknown; host?: unknown };
    return typeof v.pid === "number" && Number.isInteger(v.pid) && v.pid > 0 && v.host === c.hostname && c.isAlive(v.pid);
  } catch {
    return false;
  }
}

interface Begun {
  handle: SpawnHandle;
  logFile: string;
  prevStartedAt: string;
  launch: LaunchRecord;
  scrub: (t: string) => string;
}

function openLog(dir: string, now: number): { fd: number; file: string } {
  const file = path.join(dir, `driver.${stampOf(now)}.log`);
  const fd = fs.openSync(file, "wx", 0o600);
  fs.writeSync(fd, `${new Date(now).toISOString()} resume\n`);
  return { fd, file };
}

/** Everything up to and including the spawn. Synchronous on purpose: no other call can slip in between the checks and the start. */
function begin(root: string, id: string, opts: ServerOpts | undefined, c: Ctx): Begun | ControlOutcome {
  const run = readRun(root, id);
  if (run === null) return refuse("This run has no record of its start, so the console cannot start it again.");
  if (driverAlive(run, c)) return refuse("This run is already running.");
  if (earlierProcessAlive(readMarkers(root, id), opts ?? {})) return refuse(RESUME_WAIT);
  if (lockHeldHere(root, id, c)) return refuse("Another driver holds the lock of this run folder.");
  const blocker = blockerFor(root, id, run, opts ?? {}, c.env, c.now(), true);
  if (blocker !== null || run.launch === null) return refuse(blocker ?? "The recorded start command is missing.");
  const bad = ensureControlDir(root, id);
  if (bad) return refuse(bad);
  const secrets: Record<string, string> = {};
  if (run.launch.secretEnv.includes("PLAYBOOK_ID_SECRET")) {
    const v = (opts?.loadSecret ?? loadIdSecret)();
    if (!v) return refuse("The setting PLAYBOOK_ID_SECRET is not available to the console.");
    secrets.PLAYBOOK_ID_SECRET = v;
  }
  if (run.launch.secretEnv.includes("GOLFAPI_KEY") && c.env.GOLFAPI_KEY) secrets.GOLFAPI_KEY = c.env.GOLFAPI_KEY;
  const scrub = opts?.scrub ?? ((t: string) => scrubSecret(scrubSecret(t, secrets.PLAYBOOK_ID_SECRET), secrets.GOLFAPI_KEY));
  const checked = checkedFor(root, id, run, opts ?? {}, c.env);
  if (checked === null) return refuse("The recorded start command is missing.");
  const spec = buildResumeSpec(run.launch, checked);
  let fd: number | null = null;
  try {
    const log = openLog(controlDirOf(root, id), c.now());
    fd = log.fd;
    const req: SpawnRequest = {
      command: spec.command, args: spec.args,
      options: { cwd: spec.cwd, env: childEnv(c.env, run.launch, secrets), detached: true, stdio: ["ignore", log.fd, log.fd] },
    };
    const handle = (opts?.spawnDetached ?? realSpawn)(req);
    handle.unref();
    return { handle, logFile: log.file, prevStartedAt: run.startedAt, launch: run.launch, scrub };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return refuse("A start log with this time already exists. Try again in a second.");
    return { ok: false, status: 500, error: "The driver could not be started.", detail: null };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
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

const USEFUL = (l: string): boolean => l.startsWith("batch refused to start") || l.startsWith("[batch_us]") || l.startsWith("usage:") || l.includes("error:");

function failure(root: string, id: string, b: Begun): ControlOutcome {
  const lines = readLogTail(b.logFile).split("\n").map((l) => l.trim()).filter(USEFUL).slice(-DETAIL_LINES);
  if (lines.length === 0) return { ok: false, status: 500, error: NO_DETAIL, detail: null };
  const hidden = redactIds(b.scrub(lines.join("\n")), [...launchValues(b.launch), ...vendorIdsFor(root, id)]);
  return { ok: false, status: 500, error: "The driver ended right after starting.", detail: hidden.slice(0, DETAIL_CHARS) };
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

/** Start a stopped run again from its recorded start command. One call per run at a time. */
export async function resumeRun(root: string, id: string, opts?: ServerOpts): Promise<ControlOutcome> {
  if (!isListed(root, id, opts)) return NOT_FOUND;
  const key = `${root}\0${id}`;
  const busy = inFlight();
  if (busy.has(key)) return refuse("A start of this run is already in progress.");
  busy.add(key);
  try {
    const c = ctxOf(opts);
    const begun = begin(root, id, opts, c);
    if (!("handle" in begun)) return begun;
    const out = await waitForStart(root, id, begun, opts, c);
    forgetBlocker(root, id);
    return out;
  } finally {
    busy.delete(key);
  }
}
