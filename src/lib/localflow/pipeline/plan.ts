// plan.ts — pure: the plan preview of a batch run. The driver's `--plan` line is hostile data: parsed strictly, names cleaned.
// No fs, no process. The answer carries no vendor id (the plan line has none, and only these fields are kept).

import { isValidCourseKey } from "@/lib/localflow/config";
import { STAGES, type CheckedPaths, type ResumeSpec, type UploadChoice } from "./control";
import { isInterrupted } from "./lanes";
import type { LedgerRow } from "./ledger";
import type { LaunchRecord } from "./runfile";
import type { PlanCourse, PlanResponse } from "./types";

export const MAX_PLAN_COURSES = 50_000;
export const SHOWN_COURSES = 200;
const NAME_CHARS = 120;

export interface PlanEntry {
  key: string;
  club: string | null;
  course: string | null;
  city: string | null;
  state: string | null;
  /** Present only when the plan line carries it: the step a waiting "run again" of this course starts from, else null. */
  rerunFrom?: string | null;
}

export interface PlanLine {
  sha: string;
  rows: number;
  inScope: number;
  done: number;
  skipped: number;
  beyondLimit: number;
  toRun: PlanEntry[];
  /** Present only when the plan line carries them (known step names only). */
  pendingRerun?: number;
  rerun?: { from: string; stages: string[] };
  /** Present only when the plan line carries a well-formed `upload` object: finished courses this start skips (and so does not upload). Nothing else is read from it. */
  doneNotUploaded?: number;
  /** Present only when the `upload` object has a whole number `uploadOnly`: courses that would get an upload-only attempt. */
  uploadOnly?: number;
  /** Present only when the `upload` object has `where: "drive"` (any other value is ignored). */
  uploadWhere?: "drive";
  /** Courses the driver holds for review and does not start; 0 when the line has none or a bad value. */
  heldForReview: number;
}

/** The plan command: the checked python directly (no caffeinate), `--plan` among the driver flags (before any `--` tail). */
export function buildPlanSpec(l: LaunchRecord, checked: CheckedPaths): ResumeSpec {
  const cut = l.argv.indexOf("--");
  const argv = cut < 0 ? [...l.argv, "--plan"] : [...l.argv.slice(0, cut), "--plan", ...l.argv.slice(cut)];
  return { command: checked.python, args: ["-B", "-u", checked.script, ...argv], cwd: checked.cwd };
}

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const count =(v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;

/** A name field: string (cleaned, cut, null when nothing is left) or null; undefined marks a wrong type. */
export const cleanName = (v: unknown): string | null | undefined => cleanNameTo(v, NAME_CHARS);

/** `cleanName` with its own length cut (a separate function, not a parameter: `cleanName` is passed to `.map`). */
export function cleanNameTo(v: unknown, max: number): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.replace(CONTROL, "").slice(0, max).trim();
  return t === "" ? null : t;
}

function parseEntry(v: unknown): PlanEntry | null {
  if (!isObj(v) || typeof v.key !== "string" || !isValidCourseKey(v.key)) return null;
  const [club, course, city, state] = [v.club, v.course, v.city, v.state].map(cleanName);
  if ([club, course, city, state].includes(undefined)) return null;
  const entry: PlanEntry = { key: v.key, club: club as string | null, course: course as string | null, city: city as string | null, state: state as string | null };
  if (Object.hasOwn(v, "rerunFrom")) entry.rerunFrom = knownStage(v.rerunFrom);
  return entry;
}

/** A step name the console knows, else null: anything else the driver prints is dropped. */
const knownStage = (v: unknown): string | null => (typeof v === "string" && STAGES.has(v) ? v : null);

/** The `rerun` object of a plan line: kept only with a known `from`; unknown step names are dropped. */
function parseRerun(v: unknown): PlanLine["rerun"] {
  const from = isObj(v) ? knownStage(v.from) : null;
  if (!isObj(v) || from === null || !Array.isArray(v.stages)) return undefined;
  const stages = [...new Set(v.stages.flatMap((s) => { const n = knownStage(s); return n === null ? [] : [n]; }))];
  return { from, stages };
}

/** The plan from the driver's stdout; null for anything but exactly one valid line. */
export function parsePlanLine(stdout: string): PlanLine | null {
  const lines = stdout.split("\n").filter((l) => l.trim() !== "");
  if (lines.length !== 1) return null;
  let v: unknown;
  try {
    v = JSON.parse(lines[0]);
  } catch {
    return null;
  }
  if (!isObj(v) || v.plan !== 1 || typeof v.worklistSha256 !== "string" || !/^[0-9a-f]{64}$/.test(v.worklistSha256)) return null;
  const { rows, inScope, done, skipped, beyondLimit, toRun } = v;
  if (!count(rows) || !count(inScope) || !count(done) || !count(skipped) || !count(beyondLimit)) return null;
  if (!Array.isArray(toRun) || toRun.length > MAX_PLAN_COURSES) return null;
  const entries = toRun.map(parseEntry);
  if (entries.some((e) => e === null)) return null;
  const line: PlanLine = { sha: v.worklistSha256, rows, inScope, done, skipped, beyondLimit, toRun: entries as PlanEntry[], heldForReview: count(v.heldForReview) ? v.heldForReview : 0 };
  if (count(v.pendingRerun)) line.pendingRerun = v.pendingRerun;
  const rerun = parseRerun(v.rerun);
  if (rerun !== undefined) line.rerun = rerun;
  const notUploaded = doneNotUploadedOf(v.upload);
  if (notUploaded !== undefined) line.doneNotUploaded = notUploaded;
  if (isObj(v.upload) && count(v.upload.uploadOnly)) line.uploadOnly = v.upload.uploadOnly;
  if (isObj(v.upload) && v.upload.where === "drive") line.uploadWhere = "drive";
  return line;
}

/** `doneNotUploaded` of the driver's optional `upload` object; undefined for anything malformed. */
function doneNotUploadedOf(v: unknown): number | undefined {
  return isObj(v) && count(v.doneNotUploaded) ? v.doneNotUploaded : undefined;
}

export const joined =(a: string | null, b: string | null, sep: string): string | null => (a !== null && b !== null ? `${a}${sep}${b}` : (a ?? b));

/** How the last earlier try of a course ended: a leftover marker or an interrupted failure is cut off. */
function lastOf(key: string, last: Map<string, LedgerRow>, markers: ReadonlySet<string>): PlanCourse["last"] {
  const row = last.get(key);
  if (markers.has(key) || (row !== undefined && isInterrupted(row.status, row.failureClass))) return "cut-off";
  return row?.status === "failed" ? "failed" : "new";
}

/** The answer for the page: counts over the whole list, the first 200 courses with their last state. */
export function toPlanResponse(run: string, startedAt: string, p: PlanLine, rows: LedgerRow[], markerKeys: ReadonlySet<string>, upload?: UploadChoice): PlanResponse {
  const last = new Map<string, LedgerRow>();
  for (const r of rows) last.set(r.key, r);
  const counts = { fresh: 0, failedBefore: 0, cutOff: 0 };
  const all = p.toRun.map((e): PlanCourse => ({
    key: e.key, name: joined(e.club, e.course, " · "), place: joined(e.city, e.state, ", "), last: lastOf(e.key, last, markerKeys),
    ...(e.rerunFrom === undefined ? {} : { rerunFrom: e.rerunFrom }),
  }));
  for (const c of all) counts[c.last === "new" ? "fresh" : c.last === "failed" ? "failedBefore" : "cutOff"]++;
  return {
    run, sha: p.sha, startedAt, rows: p.rows, inScope: p.inScope, done: p.done, skipped: p.skipped, beyondLimit: p.beyondLimit,
    toRun: all.length, shown: all.slice(0, SHOWN_COURSES), counts, ...(p.heldForReview > 0 ? { heldForReview: p.heldForReview } : {}),
    ...(p.pendingRerun === undefined ? {} : { pendingRerun: p.pendingRerun }), ...(p.rerun === undefined ? {} : { rerun: p.rerun }),
    ...(upload?.on ? { upload: { on: true as const, removeLocal: upload.removeLocal, ...(upload.drive === true || p.uploadWhere === "drive" ? { drive: true as const } : {}), doneNotUploaded: p.doneNotUploaded ?? 0, ...(p.uploadOnly === undefined ? {} : { uploadOnly: p.uploadOnly }) } } : {}),
  };
}
