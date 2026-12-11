// plan.ts — pure: the plan preview of a batch run. The driver's `--plan` line is hostile data: parsed strictly, names cleaned.
// No fs, no process. The answer carries no vendor id (the plan line has none, and only these fields are kept).

import { isValidCourseKey } from "@/lib/localflow/config";
import type { CheckedPaths, ResumeSpec } from "./control";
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
}

export interface PlanLine {
  sha: string;
  rows: number;
  inScope: number;
  done: number;
  skipped: number;
  beyondLimit: number;
  toRun: PlanEntry[];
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
export function cleanName(v: unknown): string | null | undefined {
  if (v === null) return null;
  if (typeof v !== "string") return undefined;
  const t = v.replace(CONTROL, "").slice(0, NAME_CHARS).trim();
  return t === "" ? null : t;
}

function parseEntry(v: unknown): PlanEntry | null {
  if (!isObj(v) || typeof v.key !== "string" || !isValidCourseKey(v.key)) return null;
  const [club, course, city, state] = [v.club, v.course, v.city, v.state].map(cleanName);
  if ([club, course, city, state].includes(undefined)) return null;
  return { key: v.key, club: club as string | null, course: course as string | null, city: city as string | null, state: state as string | null };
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
  return { sha: v.worklistSha256, rows, inScope, done, skipped, beyondLimit, toRun: entries as PlanEntry[] };
}

export const joined =(a: string | null, b: string | null, sep: string): string | null => (a !== null && b !== null ? `${a}${sep}${b}` : (a ?? b));

/** How the last earlier try of a course ended: a leftover marker or an interrupted failure is cut off. */
function lastOf(key: string, last: Map<string, LedgerRow>, markers: ReadonlySet<string>): PlanCourse["last"] {
  const row = last.get(key);
  if (markers.has(key) || (row !== undefined && isInterrupted(row.status, row.failureClass))) return "cut-off";
  return row?.status === "failed" ? "failed" : "new";
}

/** The answer for the page: counts over the whole list, the first 200 courses with their last state. */
export function toPlanResponse(run: string, startedAt: string, p: PlanLine, rows: LedgerRow[], markerKeys: ReadonlySet<string>): PlanResponse {
  const last = new Map<string, LedgerRow>();
  for (const r of rows) last.set(r.key, r);
  const counts = { fresh: 0, failedBefore: 0, cutOff: 0 };
  const all = p.toRun.map((e): PlanCourse => ({
    key: e.key, name: joined(e.club, e.course, " · "), place: joined(e.city, e.state, ", "), last: lastOf(e.key, last, markerKeys),
  }));
  for (const c of all) counts[c.last === "new" ? "fresh" : c.last === "failed" ? "failedBefore" : "cutOff"]++;
  return {
    run, sha: p.sha, startedAt, rows: p.rows, inScope: p.inScope, done: p.done, skipped: p.skipped, beyondLimit: p.beyondLimit,
    toRun: all.length, shown: all.slice(0, SHOWN_COURSES), counts,
  };
}
