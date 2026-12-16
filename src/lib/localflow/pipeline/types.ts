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
  /** run.json `workers`, or null (the "New run" dialog prefills it). */
  workers: number | null;
}

/** A run of the runs answer: `canCopy` is true when its recorded start passes the launch check, so a new run may copy its settings. */
export interface RunListEntry extends RunListItem {
  canCopy: boolean;
  /** What the run's recorded start says about upload (bare --push-root, --delete-local-after-push); the New run boxes start with it. */
  upload: { on: boolean; removeLocal: boolean; drive?: boolean };
}

export interface RunsResponse {
  runs: RunListEntry[];
  /** The console's own environment has an archive root set. Only this boolean is ever sent, never the value. */
  uploadReady: boolean;
  /** The console's own environment has a drive folder that is an existing directory. Only this boolean is ever sent, never the value. */
  driveReady: boolean;
  /** Why the drive is not ready: no folder set ("unset") or the folder is not there ("missing"); null when it is ready. Never the path. */
  driveReason: "unset" | "missing" | "invalid" | null;
}

export type StageState = "done" | "running" | "waiting" | "skipped" | "off" | "kept";

export interface StageCell {
  name: string;
  /** done: finished in this attempt. running: the first asked-for stage not yet finished. waiting: asked for, later.
   *  skipped: the pipeline recorded a skip. off: an optional stage that was not asked for.
   *  kept: a run again started at a later step, so this step's result is from an earlier attempt. */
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
  /** The last earlier attempt was cut off by a stop (status "failed", failure class "interrupted"). */
  lastPriorInterrupted: boolean;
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
  /** Failed (or held for review with newer owner decisions) and the driver is not alive: a resumed batch runs it again. */
  retryOnResume: boolean;
  /** Cut off by a stop: status "failed" with failure class "interrupted". Not an error of the course. The page
   *  shows "Paused" or "Stopped" (see RunControl.resumable) in place of "failed"; `status` keeps the raw value. */
  interrupted: boolean;
  /** The newest ledger row was a "run again" from this step (absent otherwise). */
  rerunFrom?: string;
  /** The newest row only retried the upload: its time is not a course time, so the average and the time left leave it out. */
  uploadOnly?: true;
}

export interface BoardCounts {
  /** Courses in this start's list, or null without a run file. */
  toRun: number | null;
  pending: number | null;
  current: number;
  ok: number;
  /** Failed for a reason of its own. Cut-off courses are counted in `interrupted`, not here. */
  failed: number;
  /** Completed courses whose newest row was cut off by a stop. */
  interrupted: number;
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
}

/** What a run is doing now, worked out on the server from files only (the page never decides).
 *  running: the driver is alive. stopping: alive and a stop request file is waiting (it ends within about 40 s).
 *  paused: not alive, courses are left, and the console can start it again. stopped: not alive, courses are left,
 *  and the console cannot start it again (`resumeBlocked` says why). finished: not alive and either the driver
 *  recorded a normal end or nothing is left. unknown: no run file.
 *  pausing: alive, a pause request is waiting and no stop request is: the driver starts no new course, kills
 *  nothing, and exits when the running courses end (this can take many minutes). A stop request wins over a
 *  pause request ("stopping"). After a pause the run reads "paused" or "stopped" by the same rule as after a stop. */
export type RunPhase = "running" | "pausing" | "stopping" | "paused" | "stopped" | "finished" | "unknown";

export interface RunControl {
  phase: RunPhase;
  /** Alive, started by driver code that reads stop requests, and no stop request is waiting. */
  canStop: boolean;
  /** Why Stop is not offered for a live run (older driver code), in words for the screen; else null. */
  stopBlocked: string | null;
  /** Alive, started by driver code that reads pause requests (`control.version` >= 2), and neither a pause nor a
   *  stop request is waiting: the Pause button is offered. Stop stays offered while pausing. */
  canPause: boolean;
  /** Why Pause is not offered for a live run that could otherwise take one (driver code with stop but no pause),
   *  in words for the screen; null otherwise (also null while a pause or stop request is waiting). */
  pauseBlocked: string | null;
  /** The recorded start command passes every check, whether or not the run is alive now. Course labels use this:
   *  a cut-off course reads "Paused" when true and "Stopped" when false. */
  resumable: boolean;
  /** resumable, not alive, `unfinished` > 0 and `resumeWait` is null: the Resume button is offered. */
  canResume: boolean;
  /** Resume must wait although the run is resumable: the driver is gone (crash, force kill, closed terminal) but a
   *  course process it started is still running, and a new start would run that course a second time. A sentence
   *  for the screen, shown under the phase chip; null otherwise. It does not change `resumable` or the labels. */
  resumeWait: string | null;
  /** Why the run cannot be started again from the console, in words for the screen, naming the setting and never a
   *  value (no path, no id, no secret); null when `resumable`. Shown as the warning before a stop. */
  resumeBlocked: string | null;
  /** Why "Run the list" (plan, then start with a possibly changed work list) is not offered, in words for the screen;
   *  null when it is. Same checks as Resume except the work list hash. */
  startBlocked: string | null;
  /** True (else absent) when `startBlocked` is one of the root sentences: the upload root or the drive is not set, attached or usable. */
  startRootBlocked?: boolean;
  /** Why "Add courses" is not offered: the launch and path checks of startBlocked only (a live driver or a lock does
   *  not block adding); null when it is offered. */
  addBlocked: string | null;
  /** Courses a new start would run: pending, failed without a done mark (cut-off ones included), left markers. */
  unfinished: number;
  /** When the driver recorded its end, ISO 8601; null while alive, after a crash, or for older driver code. */
  endedAt: string | null;
  /** Present only when the driver recorded that it stopped because the drive was not available (a fixed sentence, never a path). */
  endNote?: string;
}

/** pause: finish the running courses, start no new one, then exit. stop: start no new one, cut the running
 *  courses off after the grace time. resume: start the run again from its recorded start. */
export type ControlAction = "stop" | "pause" | "resume" | "plan" | "start" | "rerunPlan" | "rerun";

/** Body of POST /local/api/pipeline/control. */
export interface ControlRequest {
  run: RunId;
  action: ControlAction;
  /** "resume" only: the upload choice the page showed; the server refuses when the run's recorded start says otherwise (absent passes only for a run without upload). */
  upload?: { on: boolean; removeLocal: boolean; drive?: boolean };
  /** Required for "start" (64 lower-case hex, the `sha` of the plan the owner confirmed); rejected for any other action. */
  sha?: string;
  /** Required for "start" (the `startedAt` of the plan: the recorded start it was built from); rejected for any other action. */
  startedAt?: string;
  /** Required for "rerunPlan" and "rerun": one to ten different course keys, each of this run. */
  keys?: string[];
  /** Required for "rerunPlan" and "rerun": the step to start again from (one of CourseDetailResponse.rerun.stages). */
  from?: string;
  /** Required for "start" (the plan answer's `token`) and for "rerun" (the "rerunPlan" answer's `token` for these keys and this step). */
  token?: string;
}

/** One course of a plan preview. No vendor id. */
export interface PlanCourse {
  key: string;
  /** "club · course"; null when both are unknown. */
  name: string | null;
  /** "city, state"; null when both are unknown. */
  place: string | null;
  /** new: no earlier try; failed: its last try failed; cut-off: a stop interrupted it. */
  last: "new" | "failed" | "cut-off";
  /** A pending "run again" of this course starts from this step (only when the driver said so). */
  rerunFrom?: string | null;
}

/** Answer of action "plan": what a start would run now. `sha` is what "start" must send back. */
export interface PlanResponse {
  run: RunId;
  sha: string;
  /** `startedAt` of the run.json the plan was built from; "start" must send it back. */
  startedAt: string;
  rows: number;
  inScope: number;
  done: number;
  skipped: number;
  beyondLimit: number;
  toRun: number;
  /** The first 200 courses in run order. */
  shown: PlanCourse[];
  counts: { fresh: number; failedBefore: number; cutOff: number };
  /** Courses that wait for the owner's review and are not started (only when above 0). */
  heldForReview?: number;
  /** Courses with a "run again" still waiting (only when the driver said so). */
  pendingRerun?: number;
  /** Answer of "rerunPlan": the step it starts from and the steps that will run (known step names only). */
  rerun?: { from: string; stages: string[] };
  /** Answer of "rerunPlan": what "rerun" must send back (covers the list hash, the recorded start, the keys and the step). */
  token?: string;
  /** Present only when the recorded start uploads: `on` and `removeLocal` come from the recorded start, `doneNotUploaded` from the driver (0 when it said nothing). */
  upload?: PlanUpload;
}

export interface PlanUpload {
  on: true;
  removeLocal: boolean;
  /** The start moves each finished course to the drive instead of uploading it (the recorded start or the driver's `upload.where` says so). */
  drive?: true;
  /** Finished courses this start skips and so does not upload. */
  doneNotUploaded: number;
  /** Courses whose failed upload would be retried without running the steps again (absent when the driver did not say). */
  uploadOnly?: number;
}

export interface ControlResponse {
  ok: true;
  action: ControlAction;
  /** The phase right after the action ("stopping" after a stop; "running" or "paused" after a resume that is
   *  still starting). */
  phase: RunPhase;
  /** A short line for the screen, e.g. "Starting. The board updates in a few seconds."; null when none. */
  note: string | null;
}

/** A refused or failed control action (HTTP 400, 404, 409 or 500). */
export interface ControlError extends ApiError {
  /** For a driver that ended right after a start: the end of its start log with ids and the secret hidden;
   *  null otherwise or when withheld. */
  detail: string | null;
}

/** Body of POST /local/api/pipeline/worklist. */
export type WorklistRequest =
  | { run: RunId; action: "search"; query?: string; state?: string }
  | { run: RunId; action: "add"; keys: string[] }
  | { run: RunId; action: "bulkPlan"; query?: string; state?: string }
  | { run: RunId; action: "bulkAdd"; query?: string; state?: string; confirm: string };

/** One course found by name. No vendor id. */
export interface SearchCourse {
  key: string;
  /** "club · course"; null when both are unknown. */
  name: string | null;
  /** "city, state"; null when both are unknown. */
  place: string | null;
  holes: number | null;
  /** The course is already in the run's work list. */
  inList: boolean;
}

/** Answer of action "search": at most 50 courses; `total` counts all matches. */
export interface SearchResponse {
  run: RunId;
  total: number;
  courses: SearchCourse[];
}

export interface AddedCourse {
  key: string;
  name: string | null;
  place: string | null;
  cls: "RUN" | "RUN-degraded";
  flags: string[];
}

export interface NotAddedCourse {
  key: string;
  cls: "RUN" | "RUN-degraded" | "SKIP-needs-seed";
  flags: string[];
}

/** Answer of action "add": `rows` = rows in the work list now; `already` = courses that were in the list. */
export interface AddResponse {
  run: RunId;
  rows: number;
  added: AddedCourse[];
  already: number;
  notAdded: NotAddedCourse[];
}

/**
 * Answer of action "bulkPlan" (dryRun true, nothing written) and "bulkAdd" (dryRun false: `add` = courses added, `remaining` = still matching).
 * `matched` = `already` + `cannotRun` + `add` + `remaining`. `confirm` is a SHA-256 over the course keys to be added (no vendor id, not a file hash).
 */
export interface BulkResponse {
  run: RunId;
  matched: number;
  already: number;
  cannotRun: number;
  add: number;
  remaining: number;
  confirm: string;
  /** At most 50 of the courses to add. */
  sample: { key: string; name: string | null; place: string | null }[];
  rows: number;
  dryRun: boolean;
}

/** The one state of a course in a run. `notInThisStart`: in the work list, not in this start's list, no marker, no ledger row. */
export type CourseStatus = "running" | "pending" | "done" | "failed" | "cutOff" | "skipped" | "other" | "notInThisStart";

/** One row of the board's course table: one course, one state. No vendor ids. */
export interface CourseRow {
  key: string;
  name: string | null;
  state: string | null;
  status: CourseStatus;
  /** Failed: failure class. Skipped: reason. Other: the status as written. Pending: last earlier failure class. Else null. */
  detail: string | null;
  attempt: number | null;
  endedAt: string | null;
  /** Running: seconds so far. Finished: seconds taken. */
  seconds: number | null;
  /** 1-based place in this start's list (pending only). */
  position: number | null;
  thisStart: boolean;
  mayRetry: boolean;
  retryOnResume: boolean;
  /** Pending: ledger rows from before this start. */
  priorAttempts: number;
  /** Pending: the last earlier attempt was cut off by a stop. */
  priorInterrupted: boolean;
  /** The work list's `class` column, only for notInThisStart rows. */
  worklistClass: string | null;
  /** The newest ledger row was a "run again" from this step; else null. */
  rerunFrom: string | null;
  /** Only for a course with a push row or a receipt: what the archive says about it (see CourseArchive). */
  archive?: BoardArchive;
}

export interface BoardResponse {
  run: BoardRun;
  control: RunControl;
  counts: BoardCounts;
  eta: BoardEta;
  /** null: unknown, because the run has no run file (made with older driver code). */
  pending: PendingItem[] | null;
  current: CurrentCard[];
  completed: CompletedItem[];
  /** One row per course of this run, one state each (see CourseRow). */
  courses: CourseRow[];
  /** Run totals of the upload and removal facts (see ArchiveTotals). */
  archiveTotals: ArchiveTotals;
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

/** Shapes of one class counted over all hole windows (`raw`) and after the merge across holes (`merged`). */
export interface MergeCount {
  raw: number;
  merged: number;
}

/** The shapes after the merge across holes, from `runs/<key>/course_nosam.json`. Picked fields only; never the whole file. */
export interface MergedResponse {
  key: string;
  /** When the merged file was written, ISO 8601. */
  writtenAt: string;
  /** True when the file was written before the start of the course's newest attempt. */
  stale: boolean;
  polygons: HolePolygon[];
  /** [[west, south], [east, north]] over all merged shapes; null with no shapes. */
  bbox: [LngLatPair, LngLatPair] | null;
  counts: Record<string, MergeCount>;
}

/** The pipeline's cleanup record in the final course file: shapes farther than `limitM` metres from every hole centre line were removed. */
export interface FinalCleanup {
  limitM: number;
  /** Shapes removed per class. */
  dropped: Record<string, number>;
  treesCut: number;
  lines: number;
  /** Non-tree shapes trimmed at the limit that remain, per class. Absent in files from older code. */
  cut?: Record<string, number>;
  /** Extra pieces created when a cut split a shape, per class. */
  added?: Record<string, number>;
  /** A hole's only tees/greens kept whole although beyond the limit, per class. */
  keptWhole?: Record<string, number>;
  /** The smallest cut piece kept, in square metres. */
  floorM2?: number;
}

/** The final course, from `runs/<key>/cache/<key>.json`. Picked fields only; never the whole file, never an id. */
export interface FinalResponse {
  key: string;
  /** When the final file was written, ISO 8601. */
  writtenAt: string;
  /** True when the file was written before the start of the course's newest attempt. */
  stale: boolean;
  polygons: HolePolygon[];
  /** [[west, south], [east, north]] over all shapes; null with no shapes. */
  bbox: [LngLatPair, LngLatPair] | null;
  /** Features per class (every feature, drawn or not). */
  counts: Record<string, number>;
  /** Features that no hole lists in its `featureIds`. */
  unowned: number;
  /** null when the file has no well-formed cleanup record (built by older code). */
  cleanup: FinalCleanup | null;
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
  /** Cut off by a stop (status "failed", failure class "interrupted"). */
  interrupted: boolean;
  /** A "run again" attempt: the step it started from (absent otherwise). */
  rerunFrom?: string;
  /** The attempt only retried the upload: no steps, exit code or stage times (the page says "Upload only"). */
  uploadOnly?: true;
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
  /** `resumable` is RunControl.resumable of the run: the header reads "Paused" or "Stopped" for a cut-off course. */
  run: { id: RunId; live: boolean; hasRunFile: boolean; resumable: boolean };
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
  /** The merge across holes; null when there is no readable merged file. */
  merge: { writtenAt: string; stale: boolean; counts: Record<string, MergeCount> } | null;
  /** The final course file's time, counts and cleanup record; null when there is no readable final file. */
  final: { writtenAt: string; stale: boolean; counts: Record<string, number>; unowned: number; cleanup: FinalCleanup | null } | null;
  generatedAt: string;
  /** "Run again…" may be offered for this course: the steps it can start from; null when it may not (additive).
   *  `reason` is set (with empty `stages`) when the local folder is gone: the page shows it instead of the button. */
  rerun?: { stages: string[]; reason?: string; uploadRetry?: boolean } | null;
  /** What the archive says about this course (additive; always present from the server). */
  archive?: CourseArchive;
  /** The facts the batch driver saved with the newest result; null when it saved none. They survive when the local folder is removed. */
  summary?: CourseSummary | null;
}

export interface ApiError {
  error: string;
}

// ---- new run ----------------------------------------------------------------------------------

/** Body of POST /local/api/pipeline/newrun. `token` only with "create". */
export interface NewRunRequest {
  action: "plan" | "create";
  template: RunId;
  name: string;
  folder: string;
  workers: number;
  token?: string;
}

/** The "Check" answer of a new run: validated values and fixed labels only (no path, no command text). */
export interface NewRunPlan {
  ok: true;
  run: RunId;
  steps: string[];
  workers: number;
  timeoutMin: number | null;
  pictureYear: string | null;
  notCopied: ("limit" | "shards")[];
  freeGiB: number | null;
  retry: boolean;
  token: string;
  /** What the new run's start will do about upload (what the form chose). */
  upload: { on: boolean; removeLocal: boolean; drive?: boolean };
}

export interface NewRunCreated {
  ok: true;
  run: RunId;
  /** Only when the driver was started but its run file did not show up yet ("Still starting…"). */
  note?: string;
}

// The upload and removal types live in archiveTypes.ts; they are re-exported here so imports stay small.
import type { ArchiveTotals, BoardArchive, CourseArchive, CourseSummary } from "./archiveTypes";
export type { ArchiveWhere, DriveReason, ArchiveTotals, BoardArchive, CourseArchive, CourseSummary, LocalState, PushRecord, PushResult, SummarySources, UploadState } from "./archiveTypes";
