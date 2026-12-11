// types.ts — the JSON shapes of the pipeline console (read only). Shared by the server library, the route
// handlers under /local/api/pipeline and the board page. This file is the contract between them.
//
// RULE: no vendor id ever appears in these shapes (no golfapiId, no long id). The server drops them.
// Status and failure-class values are shown as the pipeline wrote them; an unknown value is never rejected.

/** A run folder, as a path relative to LOCAL_PIPELINE_RUNS_ROOT with 1 or 2 segments, e.g. "premium-run-2026-12-01/run".
 *  The browser only ever sends an id that the server listed; it never sends a folder path. */
export type RunId = string;

export interface RunListItem {
  id: RunId;
  /** state/run.json exists: the run was started by driver code that has the console change. */
  hasRunFile: boolean;
  hasLedger: boolean;
  /** run.json `startedAt` (the latest start of this run folder), or null without a run file. */
  startedAt: string | null;
  /** Newest change time of state/run.json and state/ledger.jsonl, ISO 8601. */
  changedAt: string | null;
  /** The driver process named in run.json is alive on this machine. */
  live: boolean;
}

export interface RunsResponse {
  runs: RunListItem[];
}

export type StageState = "done" | "running" | "waiting" | "skipped" | "off";

export interface StageCell {
  name: string;
  /** done: finished in this attempt. running: the first asked-for stage not yet finished. waiting: asked for, later.
   *  skipped: the pipeline recorded a skip. off: an optional stage that was not asked for. */
  state: StageState;
  seconds: number | null;
}

export interface HoleProgress {
  /** Hole count from the seed stage, or null before the seed stage ends. */
  expected: number | null;
  /** Hole numbers whose hole file was written during this attempt. */
  done: number[];
  /** Hole numbers whose hole file is older than this attempt (kept from an earlier attempt). */
  kept: number[];
  /** The hole whose file was written last during this attempt; null when none yet. The board poll carries only this
   *  number: the page fetches the hole's shapes (HoleResponse) when it changes. */
  lastHole: number | null;
  /** The newest hole file from an earlier attempt; null when there is none. Shown only while `lastHole` is null. */
  lastKeptHole: number | null;
}

export interface CurrentCard {
  key: string;
  /** Course name from the seed stage, or null before it ends. */
  name: string | null;
  state: string | null;
  attempt: number;
  startedAt: string;
  elapsedSeconds: number;
  /** The marker was left behind: the driver process is not alive. */
  stalled: boolean;
  stages: StageCell[];
  holes: HoleProgress;
}

export interface PendingItem {
  key: string;
  name: string | null;
  state: string | null;
  /** 1-based place in run.json `toRun`. */
  position: number;
  /** Ledger rows from before this start (attempt 1 and up). */
  priorAttempts: number;
  lastPriorStatus: string | null;
  lastPriorFailureClass: string | null;
}

export interface CompletedItem {
  key: string;
  name: string | null;
  state: string | null;
  /** The newest ledger row's status, as written ("ok", "failed", "skipped", or anything else). */
  status: string;
  /** For a skipped row this holds the skip reason. */
  failureClass: string | null;
  attempt: number;
  endedAt: string | null;
  seconds: number | null;
  /** The newest row belongs to the latest start (its `started` is not before run.json `startedAt`). */
  thisStart: boolean;
  /** Failed, the driver is alive and the course is in this start's list: a retry may still come. */
  mayRetry: boolean;
  /** Failed and the driver is not alive: a resumed batch runs it again (it has no done mark). */
  retryOnResume: boolean;
}

export interface BoardCounts {
  /** Courses in this start's list, or null without a run file. */
  toRun: number | null;
  pending: number | null;
  current: number;
  ok: number;
  failed: number;
  skipped: number;
  /** Completed courses whose status is none of ok, failed, skipped. */
  other: number;
}

export interface BoardEta {
  /** Mean `seconds` of this start's ok rows; null with none. */
  meanOkSeconds: number | null;
  /** (pending + current) x meanOkSeconds / workers; null when it cannot be worked out. */
  remainingSeconds: number | null;
}

export interface BoardRun {
  id: RunId;
  hasRunFile: boolean;
  startedAt: string | null;
  live: boolean;
  workers: number | null;
  /** Short commit id of the driver code. */
  gitCommit: string | null;
  /** null for the main pass. Reprocess passes are not shown in this version. */
  pass: string | null;
  stagesArg: string | null;
  /** The work list file changed since the run started (hash differs), or cannot be read. */
  worklistChanged: boolean;
  /** This run folder is the one the review pages read (LOCAL_REVIEW_RUN_ROOT), so course links are safe. */
  reviewLinkable: boolean;
}

export interface BoardResponse {
  run: BoardRun;
  counts: BoardCounts;
  eta: BoardEta;
  /** null: unknown, because the run has no run file (made with older driver code). */
  pending: PendingItem[] | null;
  current: CurrentCard[];
  completed: CompletedItem[];
  generatedAt: string;
}

export interface LogResponse {
  key: string;
  attempt: number;
  /** The last part of the attempt log with vendor ids hidden, or null when withheld or missing. */
  tail: string | null;
  /** Why the tail is null, in words for the screen. */
  note: string | null;
}

/** [lng, lat], the GeoJSON order. Hole files store [lat, lng]; the server swaps them (lib/coursedata/geo.ts). */
export type LngLatPair = [number, number];

export interface HolePolygon {
  /** Class name as the model wrote it ("green", "bunker", "tee", "water", "fairway", "rough", "tree", "building", ...).
   *  Unknown names are passed through; the page draws the ones it has a style for and lists the rest. */
  cls: string;
  /** Rings in GeoJSON order: the first is the outer ring, the rest are holes. Each ring is closed. */
  rings: LngLatPair[][];
  /** Model confidence 0..1, or null when the hole file has none for this shape. */
  labeler: number | null;
  specialist: number | null;
}

/** One hole's shapes, straight from `runs/<key>/holes/NN.json`: raw model output, before the later stages
 *  (OSM fill, greens, tees, trees) change the course. Picked fields only; never the whole file. */
export interface HoleResponse {
  key: string;
  hole: number;
  /** When the hole file was written, ISO 8601. */
  writtenAt: string;
  polygons: HolePolygon[];
  centerline: LngLatPair[];
  centerlineSource: string | null;
  /** [[west, south], [east, north]] over all shapes and the centerline; null with no shapes. */
  bbox: [LngLatPair, LngLatPair] | null;
  /** Shape count per class name. */
  classCounts: Record<string, number>;
  /** Seconds per model step, as written ("fetch_s", "infer_s", ...). */
  timings: Record<string, number>;
}

/** One ledger row of this course, newest first. A skip row has attempt 0 and status "skipped". */
export interface AttemptRow {
  attempt: number;
  startedAt: string | null;
  endedAt: string | null;
  seconds: number | null;
  /** As the driver wrote it ("ok", "failed", "skipped", ...); unknown values pass through. */
  status: string;
  failureClass: string | null;
  /** True when the row was written by the run's latest start. */
  thisStart: boolean;
}

export interface QcFindingRow {
  /** "FAIL" | "MAJOR" | "MINOR" | "INFO"; unknown values pass through. */
  tier: string;
  code: string;
  hole: number | null;
  /** The finding's evidence text with vendor ids hidden; null when withheld (this course's id is unknown) or absent. */
  evidence: string | null;
}

/** Picked from `runs/<key>/qc.json`; null on the response when the file is missing or unreadable. */
export interface CourseQc {
  verdict: string | null;
  /** Finding count per tier, as written. */
  perTier: Record<string, number>;
  /** Worst tier first, then hole number; at most 200 rows. */
  findings: QcFindingRow[];
  findingsTotal: number;
}

/** Everything the course drill-down page shows, for a course in any state. Picked fields only; no vendor id. */
export interface CourseDetailResponse {
  run: { id: RunId; live: boolean; hasRunFile: boolean };
  key: string;
  name: string | null;
  state: string | null;
  /** Where the board shows this course now; "unknown" when the run has no record of it but files exist. */
  lane: "current" | "pending" | "completed" | "unknown";
  /** Running marker present but the driver is not alive. */
  stalled: boolean;
  /** The running attempt, else the newest ledger attempt, else null. */
  attempt: number | null;
  /** Start of the running attempt; null when not running. */
  runningSince: string | null;
  attempts: AttemptRow[];
  /** Stage strip. For a course that is not running no stage is "running". Empty when there is no timing file. */
  stages: StageCell[];
  /** Hole files: `done` = written during the newest attempt (running or not), `kept` = older. */
  holes: HoleProgress;
  qc: CourseQc | null;
  /** True when an attempt log exists (the log route serves its tail). */
  hasLog: boolean;
  generatedAt: string;
}

export interface ApiError {
  error: string;
}
