// coursedetail.ts — pure: everything the course drill-down page shows, assembled from facts already read from disk.
// Picked fields only; nothing read from disk is spread or passed through. Free text goes through the `redact` callbacks.

import { MISSING_REASON, rerunBlockReason } from "./archive";
import { buildBoard, isInterrupted, isPushFailed, startedAtOrAfter } from "./lanes";
import { holeProgress, writtenDuringAttempt } from "./holes";
import type { LedgerRow } from "./ledger";
import { safeToken } from "./redact";
import type { Marker, RunFile } from "./runfile";
import { stageCells, type Timing } from "./stages";
import type { AttemptRow, CourseArchive, CourseDetailResponse, CourseSummary, CourseQc, HoleProgress, QcFindingRow, StageCell } from "./types";

const MAX_FINDINGS = 200;
const MAX_EVIDENCE = 300;
const OTHER = "other";
const TIER_ORDER = ["FAIL", "MAJOR", "MINOR", "INFO"];
const EPOCH = "1970-01-01T00:00:00.000Z";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

// ---- quality-check file -----------------------------------------------------------------------

function pickHole(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d{1,3}$/.test(v) ? Number(v) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

/** Redact, then cap at MAX_EVIDENCE characters (an ellipsis marks a cut). null when redact withholds the text. */
function capEvidence(text: string, redact: (t: string) => string | null): string | null {
  const hidden = redact(text);
  if (hidden === null) return null;
  const chars = Array.from(hidden);
  return chars.length > MAX_EVIDENCE ? `${chars.slice(0, MAX_EVIDENCE).join("")}…` : hidden;
}

function pickFinding(v: unknown, redact: (t: string) => string | null): QcFindingRow | null {
  if (!isObj(v) || typeof v.code !== "string" || v.code === "" || typeof v.tier !== "string" || v.tier === "") return null;
  return {
    tier: safeToken(v.tier) ?? OTHER, code: safeToken(v.code) ?? OTHER, hole: pickHole(v.hole),
    evidence: typeof v.evidence === "string" ? capEvidence(v.evidence, redact) : null,
  };
}

function pickPerTier(value: Record<string, unknown>): Record<string, number> {
  const counts = isObj(value.counts) ? value.counts : null;
  const per = counts && isObj(counts.perTier) ? counts.perTier : {};
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(per)) if (safeToken(k) !== null && typeof n === "number" && Number.isFinite(n)) out[k] = n;
  return out;
}

function tierRank(tier: string): number {
  const i = TIER_ORDER.indexOf(tier);
  return i < 0 ? TIER_ORDER.length : i;
}

function sortFindings(rows: QcFindingRow[]): QcFindingRow[] {
  const holeKey = (h: number | null): number => (h === null ? Number.POSITIVE_INFINITY : h);
  return rows
    .map((f, i) => ({ f, i }))
    .sort((a, b) => tierRank(a.f.tier) - tierRank(b.f.tier) || holeKey(a.f.hole) - holeKey(b.f.hole) || a.i - b.i)
    .map((x) => x.f);
}

/**
 * Pick verdict, per-tier counts and findings out of a parsed qc.json. null for a wrong shape.
 * `redact` hides vendor ids in a finding's evidence; it returns null to withhold the text.
 */
export function pickQc(value: unknown, redact: (text: string) => string | null): CourseQc | null {
  if (!isObj(value)) return null;
  const hasShape = Array.isArray(value.findings) || isObj(value.counts) || typeof value.verdict === "string";
  if (!hasShape) return null;
  const list = Array.isArray(value.findings) ? value.findings : [];
  const picked = sortFindings(list.flatMap((f) => { const r = pickFinding(f, redact); return r ? [r] : []; }));
  return {
    verdict: safeToken(value.verdict), perTier: pickPerTier(value),
    findings: picked.slice(0, MAX_FINDINGS), findingsTotal: picked.length,
  };
}

// ---- attempts ---------------------------------------------------------------------------------

/**
 * This course's ledger rows in reverse file order (last written first), the board's order: its row is the last one.
 * `failureClass`: a plain token as is; else through `redact` (which returns null when this course's id is unknown).
 */
export function attemptRows(rows: LedgerRow[], opts: { startedAt: string | null; redact: (text: string) => string | null }): AttemptRow[] {
  return [...rows].reverse().map((r) => ({
    attempt: r.attempt, startedAt: r.started, endedAt: r.ended, seconds: r.seconds, status: safeToken(r.status) ?? OTHER,
    failureClass: r.failureClass === null ? null : (safeToken(r.failureClass) ?? opts.redact(r.failureClass)),
    thisStart: startedAtOrAfter(r.started, opts.startedAt), interrupted: isInterrupted(r.status, r.failureClass),
    ...(r.rerunFrom === undefined ? {} : { rerunFrom: r.rerunFrom }), ...(r.uploadOnly === true ? { uploadOnly: true as const } : {}),
  }));
}

// ---- assembly ---------------------------------------------------------------------------------

export interface CourseFacts {
  runId: string;
  /** The driver process of the run is alive (for the run header). */
  live: boolean;
  run: RunFile | null;
  key: string;
  name: string | null;
  state: string | null;
  marker: Marker | null;
  driverAlive: boolean;
  /** RunControl.resumable of the run. */
  resumable: boolean;
  /** Ledger rows; rows of other keys are ignored. */
  rows: LedgerRow[];
  timing: Timing | null;
  holeFiles: { name: string; mtimeMs: number }[];
  qc: CourseQc | null;
  hasLog: boolean;
  /** The merged file's time, stale flag and counts; null when there is no readable merged file. */
  merge: CourseDetailResponse["merge"];
  /** The final course file's time, counts and cleanup record; null when there is no readable final file. */
  final: CourseDetailResponse["final"];
  /** Epoch milliseconds. */
  now: number;
  /** The steps a "run again" may start from when the page may offer it (start from the page is possible); null or absent when not. */
  rerunStages?: string[] | null;
  /** This run folder is the one the review pages read (same fact as the board's `reviewLinkable`). Absent: false. */
  reviewLinkable?: boolean;
  /** The course folder exists on this Mac (one lstat); false: no run again is offered. Absent: not checked. */
  folderExists?: boolean;
  /** The run's recorded start uploads (for the note beside "Run again…"); absent or false: no note. */
  uploadOn?: boolean;
  /** What the archive says about the course (extra fields are not copied). Absent: the response has no archive block. */
  archive?: CourseArchive | null;
  /** The saved summary (vendor ids already hidden); null or absent when none. */
  summary?: CourseSummary | null;
  /** Hides vendor ids in `failureClass` text that is not a plain token; returns null to withhold (own id unknown). */
  redact: (text: string) => string | null;
}

/** The lane via the board's own rule: build a one-course board and see where the course lands. */
function laneOf(f: CourseFacts, rows: LedgerRow[]): { lane: CourseDetailResponse["lane"]; stalled: boolean } {
  const run = f.run === null ? null : { ...f.run, toRun: f.run.toRun.filter((k) => k === f.key), skipped: f.run.skipped.filter((s) => s.key === f.key) };
  const empty: HoleProgress = { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null };
  const board = buildBoard({
    run, rows, markers: f.marker ? [f.marker] : [], driverAlive: f.driverAlive, now: f.now,
    facts: () => ({ name: null, state: null, stages: [], holes: empty }),
  });
  if (board.current.length > 0) return { lane: "current", stalled: board.current[0].stalled };
  if (board.pending?.length) return { lane: "pending", stalled: false };
  return { lane: board.completed.length > 0 ? "completed" : "unknown", stalled: false };
}

/** Where this attempt's run again started: while it runs (no ledger row yet) the run file's `rerun` when it names the course; else the newest row's. */
function rerunFromOf(f: CourseFacts, running: boolean, newest: LedgerRow | undefined): string | null {
  if (running) return f.run?.rerun?.keys.includes(f.key) ? f.run.rerun.from : null;
  return newest?.rerunFrom ?? null;
}

function stageStrip(f: CourseFacts, attemptStart: string | null, newest: LedgerRow | undefined): StageCell[] {
  const running = f.marker !== null && f.driverAlive;
  if (f.run === null || (f.timing === null && !running)) return [];
  const cells = stageCells({
    stageOrder: f.run.stageOrder, optionalStages: f.run.optionalStages, stagesArg: f.run.stagesArg, defaultStages: f.run.defaultStages,
    courseRunFlags: f.run.courseRunFlags, timing: f.timing, attemptStartedAt: attemptStart ?? EPOCH, rerunFrom: rerunFromOf(f, running, newest),
    uploadOnly: f.marker !== null ? f.marker.uploadOnly === true : newest?.uploadOnly === true, // the marker says so while it runs; the ledger row after
  });
  return running ? cells : cells.map((c) => (c.state === "running" ? { ...c, state: "waiting" } : c));
}

/** Start of the course's newest attempt: the running marker's, else the newest ledger row's that has one (`rows` = this course's rows). */
export function attemptStartOf(marker: Marker | null, rows: LedgerRow[]): string | null {
  return marker?.started ?? [...rows].reverse().find((r) => r.started !== null)?.started ?? null;
}

/** True when a file written at `mtimeMs` predates the newest attempt (the rule of the hole `kept` list); false when the start is unknown. */
export function writtenBeforeAttempt(mtimeMs: number, attemptStart: string | null): boolean {
  const start = attemptStart === null ? Number.NaN : Date.parse(attemptStart);
  return Number.isFinite(start) && !writtenDuringAttempt(mtimeMs, start);
}

/** The board's row is the last written; a skip row (attempt 0) has no attempt. */
const headerAttempt = (last: AttemptRow | undefined): number | null => (last !== undefined && last.attempt >= 1 ? last.attempt : null);

/** "Run again…" is offered for a finished or failed (not cut off) newest result when the run allows a start from the page. */
function rerunOf(f: CourseFacts, lane: CourseDetailResponse["lane"], newest: AttemptRow | undefined, uploadFailure: boolean, retryNote: boolean): CourseDetailResponse["rerun"] {
  // An upload failure (also in the pending lane) is offered like a settled result. `uploadRetry` asks the page for the note about a resume that only uploads.
  if (uploadFailure && f.rerunStages && f.rerunStages.length > 0 && lane !== "current") return { stages: f.rerunStages, ...(retryNote ? { uploadRetry: true } : {}) };
  const settled = newest !== undefined && (newest.status === "ok" || newest.status === "failed") && !newest.interrupted;
  return f.rerunStages && f.rerunStages.length > 0 && lane === "completed" && settled ? { stages: f.rerunStages } : null;
}

const pickArchive = (a: CourseArchive): CourseArchive => ({
  upload: a.upload, local: a.local, keptForReview: a.keptForReview, removalAsked: a.removalAsked, removalIncomplete: a.removalIncomplete,
  files: a.files, bytes: a.bytes, storageClass: a.storageClass, pushedAt: a.pushedAt,
  ...(a.alreadyThere === undefined ? {} : { alreadyThere: a.alreadyThere }), ...(a.uploadOnly === true ? { uploadOnly: true as const } : {}),
  ...(a.folderChanged === true ? { folderChanged: true as const } : {}),
  ...(a.existsDifferent === true ? { existsDifferent: true as const } : {}), ...(a.held === undefined ? {} : { held: a.held }),
  ...(a.different === undefined ? {} : { different: a.different }), ...(a.differentFiles === undefined ? {} : { differentFiles: a.differentFiles }),
});

/** The run again offer; with the local folder gone (a course with a result) it is empty and carries the reason. */
function rerunFor(f: CourseFacts, lane: CourseDetailResponse["lane"], newest: AttemptRow | undefined): CourseDetailResponse["rerun"] {
  const last = f.rows.filter((r) => r.key === f.key).pop(); // the raw newest row: AttemptRow's failure class is redacted
  const uploadFailure = last !== undefined && isPushFailed(last.status, last.failureClass);
  const retryNote = uploadFailure && last.failureClass === "push-failed" && last.push?.result !== "folder-changed" && last.push?.result !== "exists-different" && f.uploadOn === true; // the driver runs a refused or changed-folder upload normally; an exists-different one has its own instruction
  const reason = f.archive ? rerunBlockReason(f.archive.local) : null;
  if (reason !== null) return { stages: [], reason };
  // A course that has a result but no folder on this Mac cannot be run again, whatever the run allows.
  // An upload failure that waits in the pending lane (earlier start) counts like a settled one.
  return f.folderExists === false && (lane === "completed" || (uploadFailure && lane === "pending")) ? { stages: [], reason: MISSING_REASON } : rerunOf(f, lane, newest, uploadFailure, retryNote);
}

/** Assemble the drill-down response from facts already read. The lane rule is the board's (`buildBoard`). */
export function buildCourseDetail(f: CourseFacts): CourseDetailResponse {
  const rows = f.rows.filter((r) => r.key === f.key);
  const attempts = attemptRows(rows, { startedAt: f.run?.startedAt ?? null, redact: f.redact });
  const { lane, stalled } = laneOf(f, rows);
  const attemptStart = attemptStartOf(f.marker, rows);
  const startMs = attemptStart === null || !Number.isFinite(Date.parse(attemptStart)) ? Number.POSITIVE_INFINITY : Date.parse(attemptStart);
  return {
    run: { id: f.runId, live: f.live, hasRunFile: f.run !== null, resumable: f.resumable, reviewLinkable: f.reviewLinkable === true }, key: f.key, name: f.name, state: f.state, lane, stalled,
    attempt: f.marker ? f.marker.attempt : headerAttempt(attempts[0]), runningSince: f.marker?.started ?? null, attempts,
    stages: stageStrip(f, attemptStart, rows[rows.length - 1]), holes: holeProgress(f.holeFiles, startMs, f.timing?.holes ?? null), qc: f.qc,
    hasLog: f.hasLog, merge: f.merge, final: f.final, generatedAt: new Date(f.now).toISOString(), rerun: rerunFor(f, lane, attempts[0]),
    ...(f.archive ? { archive: pickArchive(f.archive), summary: f.summary ?? null } : {}),
  };
}
