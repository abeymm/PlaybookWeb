// paths.ts — pure path resolution for the pipeline console, always inside LOCAL_PIPELINE_RUNS_ROOT.
//
//   <root>/<id>/state/run.json | ledger.jsonl | running/<key>.json     (id = 1 or 2 folder names)
//   <root>/<id>/logs/<key>.attempt<N>.log
//   <root>/<id>/state/push/<key>.json                                  (the upload receipt, written only after a verified upload)
//   <root>/<id>/runs/<key>/timing.json | qc.json | course_nosam.json | cache/<key>.json | holes/NN.json   (NN = two digits, hole 1..99)
// Path building only (the server decides what is read or written). The browser never sends a folder path, only an id the server listed.

import path from "node:path";
import { isValidCourseKey } from "@/lib/localflow/config";

export class PipelinePathError extends Error {}

/** The runs root from LOCAL_PIPELINE_RUNS_ROOT: an absolute path, no default. */
export function getRunsRoot(env: Record<string, string | undefined> = process.env): { ok: true; root: string } | { ok: false; error: string } {
  const raw = env.LOCAL_PIPELINE_RUNS_ROOT;
  if (!raw) return { ok: false, error: "LOCAL_PIPELINE_RUNS_ROOT is not set (absolute path of the folder that holds the batch run folders)" };
  if (!path.isAbsolute(raw) || raw.includes("\0")) return { ok: false, error: "LOCAL_PIPELINE_RUNS_ROOT must be an absolute path" };
  return { ok: true, root: path.resolve(raw) };
}

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** True for a run id: 1 or 2 plain folder names joined by "/", no "..". */
export function isValidRunId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const parts = id.split("/");
  return parts.length >= 1 && parts.length <= 2 && parts.every((p) => SEGMENT.test(p) && !p.includes(".."));
}

function inside(root: string, p: string): string {
  const resolved = path.resolve(p);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw new PipelinePathError("path escapes the runs root");
  return resolved;
}

function assertKey(key: string): void {
  if (typeof key !== "string" || !isValidCourseKey(key) || key.includes("/") || key.includes("\\") || key.includes("\0")) {
    throw new PipelinePathError(`invalid course key '${String(key).slice(0, 80)}'`);
  }
}

/** The run folder for an id, checked to be inside the root. */
export function runDir(root: string, id: string): string {
  if (!isValidRunId(id)) throw new PipelinePathError("invalid run id");
  return inside(root, path.join(root, id));
}
export const stateDir = (root: string, id: string): string => path.join(runDir(root, id), "state");
export const runFilePath = (root: string, id: string): string => path.join(stateDir(root, id), "run.json");
export const ledgerPath = (root: string, id: string): string => path.join(stateDir(root, id), "ledger.jsonl");
/** `<run>/state/push`: the folder of upload receipts. */
export const pushDir = (root: string, id: string): string => path.join(stateDir(root, id), "push");
/** `<run>/state/push/<key>.json`: one course's upload receipt. */
export function receiptPath(root: string, id: string, key: string): string {
  assertKey(key);
  return path.join(pushDir(root, id), `${key}.json`);
}
export const runningDir = (root: string, id: string): string => path.join(stateDir(root, id), "running");
export function markerPath(root: string, id: string, key: string): string {
  assertKey(key);
  return path.join(runningDir(root, id), `${key}.json`);
}
/** `<run>/runs/<key>`: the per-course folder. */
export function courseDir(root: string, id: string, key: string): string {
  assertKey(key);
  return path.join(runDir(root, id), "runs", key);
}
/** `<run>/runs/<key>/course_nosam.json`: the merged-across-holes file the generate step writes. */
export const courseNosamPath = (root: string, id: string, key: string): string => path.join(courseDir(root, id, key), "course_nosam.json");
/** `<run>/runs/<key>/cache/<key>.json`: the final course file the pipeline writes (a JSON array with one course). */
export const finalCoursePath = (root: string, id: string, key: string): string => path.join(courseDir(root, id, key), "cache", `${key}.json`);
export const timingPath = (root: string, id: string, key: string): string => path.join(courseDir(root, id, key), "timing.json");
/** `<run>/runs/<key>/qc.json`: the quality-check file. */
export const qcFilePath = (root: string, id: string, key: string): string => path.join(courseDir(root, id, key), "qc.json");
export const holesDir = (root: string, id: string, key: string): string => path.join(courseDir(root, id, key), "holes");
/** True for a hole number the console accepts: an integer 1..99. */
export const isValidHoleNumber = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 99;

/** `<run>/runs/<key>/holes/NN.json` for hole `n` (an integer 1..99, written with two digits). */
export function holeFilePath(root: string, id: string, key: string, n: number): string {
  if (!isValidHoleNumber(n)) throw new PipelinePathError("invalid hole number");
  return path.join(holesDir(root, id, key), `${String(n).padStart(2, "0")}.json`);
}
export function logPath(root: string, id: string, key: string, attempt: number): string {
  assertKey(key);
  if (!Number.isInteger(attempt) || attempt < 0) throw new PipelinePathError("invalid attempt");
  return path.join(runDir(root, id), "logs", `${key}.attempt${attempt}.log`);
}
