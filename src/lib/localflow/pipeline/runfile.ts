// runfile.ts — pure, tolerant parsers for state/run.json and a running/<key>.json marker.
// A wrong shape gives null; unknown extra fields are ignored.

import { isValidCourseKey } from "@/lib/localflow/config";
import { STAGES } from "./control";

export interface RunFile {
  startedAt: string;
  pid: number | null;
  host: string | null;
  gitCommit: string | null;
  pass: string | null;
  worklist: { path: string; sha256: string | null } | null;
  workers: number | null;
  stagesArg: string | null;
  courseRunFlags: string[];
  stageOrder: string[];
  optionalStages: string[];
  defaultStages: string[];
  toRun: string[];
  skipped: { key: string; reason: string | null }[];
  /** `control.version` (0 when absent or not an integer): 1 means the driver takes the lock and obeys stop.json. */
  controlVersion: number;
  /** The recorded start command; null when absent or of any wrong shape (never partly trusted). */
  launch: LaunchRecord | null;
  /** The driver's recorded normal end; null while alive, after a crash, or for older driver code. */
  ended: { at: string; reason: string } | null;
  /** The start's run again (`rerun`): the step and the courses; null when absent or of a wrong shape. */
  rerun: { from: string; keys: string[] } | null;
}

export interface LaunchRecord {
  python: string;
  script: string;
  cwd: string;
  argv: string[];
  env: Record<string, string>;
  secretEnv: string[];
}

export interface Marker {
  key: string;
  attempt: number;
  started: string;
  pid: number | null;
  driverPid: number | null;
  /** The driver wrote `uploadOnly: true`: this attempt only uploads (no steps run). Absent otherwise. */
  uploadOnly?: true;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const keys = (v: unknown): string[] =>
  (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && isValidCourseKey(x)) : []).filter((k, i, all) => all.indexOf(k) === i);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function parseWorklistRef(v: unknown): RunFile["worklist"] {
  if (!isObj(v) || typeof v.path !== "string") return null;
  return { path: v.path, sha256: str(v.sha256) };
}

function parseSkipped(v: unknown): RunFile["skipped"] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((e) => (isObj(e) && typeof e.key === "string" && isValidCourseKey(e.key) ? [{ key: e.key, reason: str(e.reason) }] : []));
}

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const allStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");

function parseLaunch(v: unknown): LaunchRecord | null {
  if (!isObj(v) || !nonEmpty(v.python) || !nonEmpty(v.script) || !nonEmpty(v.cwd)) return null;
  if (!allStrings(v.argv) || !allStrings(v.secretEnv) || !isObj(v.env)) return null;
  const env = v.env;
  if (!Object.values(env).every((x) => typeof x === "string")) return null;
  return { python: v.python, script: v.script, cwd: v.cwd, argv: [...v.argv], env: { ...(env as Record<string, string>) }, secretEnv: [...v.secretEnv] };
}

function parseEnded(v: unknown): RunFile["ended"] {
  return isObj(v) && typeof v.at === "string" && typeof v.reason === "string" ? { at: v.at, reason: v.reason } : null;
}

function parseRerun(v: unknown): RunFile["rerun"] {
  if (!isObj(v) || typeof v.from !== "string" || !STAGES.has(v.from)) return null;
  return { from: v.from, keys: keys(v.keys) };
}

function parseControlVersion(v: unknown): number {
  const n = isObj(v) ? v.version : null;
  return typeof n === "number" && Number.isInteger(n) && n >= 0 ? n : 0;
}

/** Parse state/run.json; null when it is not an object with `startedAt` and a `toRun` list. */
export function parseRunFile(value: unknown): RunFile | null {
  if (!isObj(value) || typeof value.startedAt !== "string" || !Array.isArray(value.toRun)) return null;
  return {
    startedAt: value.startedAt, pid: num(value.pid), host: str(value.host), gitCommit: str(value.gitCommit), pass: str(value.pass),
    worklist: parseWorklistRef(value.worklist), workers: num(value.workers), stagesArg: str(value.stagesArg),
    courseRunFlags: strs(value.courseRunFlags), stageOrder: strs(value.stageOrder), optionalStages: strs(value.optionalStages),
    defaultStages: strs(value.defaultStages), toRun: keys(value.toRun), skipped: parseSkipped(value.skipped),
    controlVersion: parseControlVersion(value.control), launch: parseLaunch(value.launch), ended: parseEnded(value.ended), rerun: parseRerun(value.rerun),
  };
}

/** Parse a running/<key>.json marker; null for a wrong shape. */
export function parseMarker(value: unknown): Marker | null {
  if (!isObj(value) || typeof value.key !== "string" || !isValidCourseKey(value.key) || typeof value.started !== "string") return null;
  const attempt = num(value.attempt);
  return {
    key: value.key, attempt: attempt !== null && Number.isInteger(attempt) ? attempt : 0, started: value.started, pid: num(value.pid), driverPid: num(value.driverPid),
    ...(value.uploadOnly === true ? { uploadOnly: true as const } : {}),
  };
}
