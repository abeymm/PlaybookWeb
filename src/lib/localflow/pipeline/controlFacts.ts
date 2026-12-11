// controlFacts.ts — SERVER-ONLY: the facts the Stop/Resume rules in control.ts need, read from disk, plus their caches.
// Imported by server.ts (so it must not import server.ts). The recorded start command (`launch`) is used here and in
// controlServer.ts only; nothing from it is ever returned to a caller except the fixed sentences of resumeBlocker.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { LOCAL_PATHS, PLAYBOOK_ROOT } from "@/lib/localflow/config";
import { idSecretAvailable } from "@/lib/localflow/bookServer";
import { checkedPaths, controlState, resumeBlocker, startBlocker, unfinishedCount, worklistPathOf, WORKLIST_TOO_LARGE, type CheckedPaths, type ControlFacts } from "./control";
import { runDir, stateDir } from "./paths";
import type { Marker, RunFile } from "./runfile";
import type { CompletedItem, CurrentCard, PendingItem, RunControl } from "./types";

/** What the spawner is asked to start (a plain argument list, never a shell string). */
export interface SpawnRequest {
  command: string;
  args: string[];
  options: { cwd: string; env: Record<string, string>; detached: true; stdio: ["ignore", number, number] };
}
export interface SpawnHandle {
  /** Called once with the exit code (-1 for a start error or a signal). */
  onExit: (cb: (code: number | null) => void) => void;
  unref: () => void;
}

/** The plan child (run synchronously, no shell, output capped). */
export interface PlanRequest {
  command: string;
  args: string[];
  options: { cwd: string; env: Record<string, string>; timeoutMs: number; maxBuffer: number };
}
export interface PlanResult {
  /** Exit code; null when killed or not started. */
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  /** Output went over the cap (the child was killed). */
  overflow: boolean;
}

/** Injection points for the control side; the defaults are the real Keychain, process table and clock. */
export interface ControlDeps {
  trainingRoots?: string[];
  allowedPython?: string;
  /** Real path of the Playbook root (default PLAYBOOK_ROOT). */
  playbookRoot?: string;
  secretAvailable?: (name: string) => boolean;
  loadSecret?: () => string | null;
  spawnDetached?: (req: SpawnRequest) => SpawnHandle;
  sleep?: (ms: number) => Promise<void>;
  /** Runs the plan child to its end (default: spawnSync). Tests inject it. */
  runPlan?: (req: PlanRequest) => PlanResult;
  scrub?: (text: string) => string;
  /** Signal 0 to the process group of `pid` (default `process.kill(-pid, 0)`); throws like it. Tests inject it. */
  killGroup?: (pid: number) => void;
}

const MAX_WORKLIST_BYTES = 64 * 1024 * 1024;
const BLOCKER_TTL_MS = 5_000;
const blockerCache = new Map<string, { at: number; startedAt: string; value: string | null }>();
const hashCache = new Map<string, { size: number; mtimeMs: number; sha: string }>();

/** Forget the control caches (tests). */
export function resetControlCaches(): void {
  blockerCache.clear();
  hashCache.clear();
}
export const forgetBlocker = (root: string, id: string): void => {
  blockerCache.delete(`${root}\0${id}\0resume`);
  blockerCache.delete(`${root}\0${id}\0start`);
};

export const controlDirOf = (root: string, id: string): string => path.join(stateDir(root, id), "control");
export const stopFileOf = (root: string, id: string): string => path.join(controlDirOf(root, id), "stop.json");
export const pauseFileOf = (root: string, id: string): string => path.join(controlDirOf(root, id), "pause.json");

function exists(file: string): boolean {
  try {
    fs.lstatSync(file);
    return true;
  } catch {
    return false;
  }
}

/** True when a stop request file waits in state/control (any kind of entry counts as a request). */
export const stopWaiting = (root: string, id: string): boolean => exists(stopFileOf(root, id));
/** True when a pause request file waits in state/control. */
export const pauseWaiting = (root: string, id: string): boolean => exists(pauseFileOf(root, id));

function realOrNull(p: string): string | null {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

function defaultTrainingRoots(): string[] {
  const names = (() => {
    try {
      return fs.readdirSync(path.join(PLAYBOOK_ROOT, "worktrees")).filter((n) => n.startsWith("Training-"));
    } catch {
      return [];
    }
  })();
  const all = [path.join(PLAYBOOK_ROOT, "Training"), ...names.map((n) => path.join(PLAYBOOK_ROOT, "worktrees", n))];
  return all.flatMap((p) => {
    const r = realOrNull(p);
    return r === null ? [] : [r];
  });
}

/** SHA-256 of a plain file, recomputed only when its size or write time changes; null when unreadable; a file over 64 MB is not read. */
function hashFile(file: string, fresh = false): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) return null;
    if (st.size > MAX_WORKLIST_BYTES) return WORKLIST_TOO_LARGE;
    const hit = hashCache.get(file);
    if (!fresh && hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.sha;
    const sha = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
    hashCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, sha });
    return sha;
  } catch {
    return null;
  }
}

/** `fresh`: the work list hash is always recomputed (never taken from the size+write time cache). */
export function buildFacts(root: string, id: string, deps: ControlDeps, env: Record<string, string | undefined>, fresh = false): ControlFacts {
  return {
    runDir: realOrNull(runDir(root, id)) ?? runDir(root, id),
    allowedPython: deps.allowedPython ?? LOCAL_PATHS.python,
    trainingRoots: deps.trainingRoots ?? defaultTrainingRoots(),
    playbookRoot: realOrNull(deps.playbookRoot ?? PLAYBOOK_ROOT) ?? PLAYBOOK_ROOT,
    serverEnv: env,
    exists: (p) => fs.existsSync(p),
    realpath: realOrNull,
    worklistSha256: (file) => hashFile(file, fresh),
    secretAvailable: (name) => {
      if (deps.secretAvailable) return deps.secretAvailable(name);
      return name === "GOLFAPI_KEY" ? Boolean(env.GOLFAPI_KEY) : idSecretAvailable();
    },
  };
}

/** The checked python, script and working folder to spawn with (call after the blocker came back null). */
export function checkedFor(root: string, id: string, run: RunFile, deps: ControlDeps, env: Record<string, string | undefined>): CheckedPaths | null {
  return run.launch === null ? null : checkedPaths(run.launch, buildFacts(root, id, deps, env));
}

/**
 * The resume blocker (or, with mode "start", the start blocker) of a run, cached about 5 s per run and mode unless `fresh`.
 * `confirmedSha` (start only) is never cached: the hash must be compared now.
 */
export function blockerFor(
  root: string, id: string, run: RunFile, deps: ControlDeps, env: Record<string, string | undefined>, now: number, fresh = false,
  mode: "resume" | "start" = "resume", confirmedSha?: string,
): string | null {
  const key = `${root}\0${id}\0${mode}`;
  const hit = blockerCache.get(key);
  const useCache = !fresh && confirmedSha === undefined;
  if (useCache && hit && now - hit.at < BLOCKER_TTL_MS && hit.startedAt === run.startedAt) return hit.value;
  const facts = buildFacts(root, id, deps, env, confirmedSha !== undefined);
  const value = mode === "start" ? startBlocker(run, facts, confirmedSha) : resumeBlocker(run, facts);
  if (confirmedSha === undefined) blockerCache.set(key, { at: now, startedAt: run.startedAt, value });
  return value;
}

/** SHA-256 of the work list the recorded start names, now; null when it cannot be read (call after a blocker came back null). */
export function currentWorklistSha(root: string, id: string, run: RunFile, deps: ControlDeps, env: Record<string, string | undefined>): string | null {
  const wl = run.launch === null ? null : worklistPathOf(run.launch);
  const f = buildFacts(root, id, deps, env, true);
  const real = wl === null ? null : f.realpath(wl);
  const sha = real === null ? null : f.worklistSha256(real);
  return sha === WORKLIST_TOO_LARGE ? null : sha;
}

/** True when state/lock.json names a live process of this host. */
export function lockHeldBy(root: string, id: string, c: { hostname: string; isAlive: (pid: number) => boolean }): boolean {
  try {
    const file = path.join(stateDir(root, id), "lock.json");
    if (!fs.lstatSync(file).isFile()) return false;
    const v = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: unknown; host?: unknown };
    return typeof v.pid === "number" && Number.isInteger(v.pid) && v.pid > 0 && v.host === c.hostname && c.isAlive(v.pid);
  } catch {
    return false;
  }
}

export interface BoardParts {
  pending: PendingItem[] | null;
  completed: CompletedItem[];
  current: CurrentCard[];
}

/** The default group signal: throws unless the process group `pid` has a member we may signal or that exists (EPERM). */
const signalGroup = (pid: number): void => void process.kill(-pid, 0);

/** Only a clean success or EPERM counts as alive; ESRCH and any other error count as not alive. */
function groupAlive(pid: number, kill: (pid: number) => void): boolean {
  try {
    kill(pid);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

const validGroupPid = (pid: number | null): pid is number => pid !== null && Number.isInteger(pid) && pid > 1 && pid < 2 ** 31;

/** A course process of a dead driver still has a live process group (by id only): any marker with a valid pid. Never cached. */
export function earlierProcessAlive(markers: Marker[], deps: ControlDeps): boolean {
  const kill = deps.killGroup ?? signalGroup;
  return markers.some((m) => validGroupPid(m.pid) && groupAlive(m.pid, kill));
}

/** The RunControl of a run from files only. `run` is null when there is no readable run file. */
export function controlFor(
  root: string, id: string, run: RunFile | null, alive: boolean, parts: BoardParts, deps: ControlDeps, env: Record<string, string | undefined>, now: number, earlierAlive = false, lockHeld = false,
): RunControl {
  const unfinished = unfinishedCount(parts);
  if (run === null) {
    return controlState({ hasRunFile: false, alive: false, controlVersion: 0, stopRequested: false, pauseRequested: false, endedReason: null, endedAt: null, blocker: null, unfinished, earlierAlive: false });
  }
  return controlState({
    hasRunFile: true, alive, controlVersion: run.controlVersion, stopRequested: stopWaiting(root, id), pauseRequested: pauseWaiting(root, id),
    endedReason: run.ended?.reason ?? null, endedAt: run.ended?.at ?? null, blocker: blockerFor(root, id, run, deps, env, now), unfinished, earlierAlive: !alive && earlierAlive,
    startBlocker: blockerFor(root, id, run, deps, env, now, false, "start"), lockHeld,
  });
}
