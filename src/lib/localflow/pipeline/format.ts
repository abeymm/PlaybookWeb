// format.ts — pure helpers for the pipeline board page (no React, no browser APIs). Unit-tested.

import type {
  AttemptRow,
  BoardResponse,
  CompletedItem,
  ControlRequest,
  CurrentCard,
  HoleProgress,
  PendingItem,
  QcFindingRow,
  RunControl,
  RunListItem,
  RunPhase,
  StageCell,
} from "./types";

/** "45s", "12m 05s", "1h 03m"; "–" for null. Rounds to whole seconds first. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return "–";
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, "0");
  if (h > 0) return `${h}h ${two(m)}m`;
  if (m > 0) return `${m}m ${two(s)}s`;
  return `${s}s`;
}

/** First 8 characters of a course key. */
export function shortKey(key: string): string {
  return key.slice(0, 8);
}

/** Local date and time of an ISO string; "–" for null; the input itself when it is not a date. */
export function localTime(iso: string | null): string {
  if (!iso) return "–";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function changedMs(r: RunListItem): number {
  const t = r.changedAt ? Date.parse(r.changedAt) : NaN;
  return Number.isNaN(t) ? -Infinity : t;
}

/** The wanted id if listed, else the first live run, else the newest by changedAt, else null. */
export function pickDefaultRun(runs: RunListItem[], wanted: string | null): string | null {
  if (runs.length === 0) return null;
  if (wanted !== null && runs.some((r) => r.id === wanted)) return wanted;
  const live = runs.find((r) => r.live);
  if (live) return live.id;
  let best = runs[0];
  for (const r of runs) if (changedMs(r) > changedMs(best)) best = r;
  return best.id;
}

/** Poll interval while something is running, and the slow one. */
export const LIVE_POLL_MS = 2000;
export const SLOW_POLL_MS = 10000;

/** After a resume was accepted the board polls fast for this long. */
export const RESUME_FAST_MS = 30000;

type PollBoard = Pick<BoardResponse, "run" | "current"> & { control?: Pick<RunControl, "phase"> };

/** 2000 ms while the run is live, a card is current, the run is stopping, or `nowMs` is before `fastUntilMs`
 *  (the window after an accepted resume); else 10000 ms. */
export function pollMs(board: PollBoard | null, fastUntilMs: number = 0, nowMs: number = 0): number {
  if (nowMs < fastUntilMs) return LIVE_POLL_MS;
  if (board && (board.run.live || board.current.length > 0 || board.control?.phase === "stopping" || board.control?.phase === "pausing")) return LIVE_POLL_MS;
  return SLOW_POLL_MS;
}

/** The course page polls fast only for a course now running in a live run. */
export function coursePollMs(detail: { run: { live: boolean }; lane: string } | null): number {
  return detail && detail.run.live && detail.lane === "current" ? LIVE_POLL_MS : SLOW_POLL_MS;
}

export type CompletedFilter = "all" | "ok" | "failed" | "interrupted" | "skipped" | "other";

/** An interrupted row (cut off by a stop) is never in "failed". */
export function completedBucket(status: string, interrupted: boolean = false): Exclude<CompletedFilter, "all"> {
  if (interrupted) return "interrupted";
  return status === "ok" || status === "failed" || status === "skipped" ? status : "other";
}

export function completedCounts(items: CompletedItem[]): Record<CompletedFilter, number> {
  const counts: Record<CompletedFilter, number> = { all: items.length, ok: 0, failed: 0, interrupted: 0, skipped: 0, other: 0 };
  for (const i of items) counts[completedBucket(i.status, i.interrupted)] += 1;
  return counts;
}

export function filterCompleted(items: CompletedItem[], filter: CompletedFilter): CompletedItem[] {
  return filter === "all" ? items : items.filter((i) => completedBucket(i.status, i.interrupted) === filter);
}

/** "Paused" (the console can start the run again) or "Stopped" for a cut-off course; else the raw status. */
export function completedLabel(item: Pick<CompletedItem, "status" | "interrupted">, resumable: boolean): string {
  return item.interrupted ? (resumable ? "Paused" : "Stopped") : item.status;
}

/** The same label for a ledger row of the drill-down page. */
export function attemptLabel(row: Pick<AttemptRow, "status" | "interrupted">, resumable: boolean): string {
  return row.interrupted ? (resumable ? "Paused" : "Stopped") : row.status;
}

const PHASE_LABEL: Record<RunPhase, string> = {
  running: "Running",
  pausing: "Pausing",
  stopping: "Stopping",
  paused: "Paused",
  stopped: "Stopped",
  finished: "Finished",
  unknown: "",
};

/** Chip text of a run phase; empty for unknown. */
export function phaseLabel(phase: RunPhase): string {
  return PHASE_LABEL[phase] ?? "";
}

/** "Resume (N left)" for a paused run; "Retry N unfinished" for a finished one that still has courses left. */
export function resumeButtonLabel(control: Pick<RunControl, "phase" | "canResume" | "unfinished">): string {
  return control.phase === "finished" ? `Retry ${control.unfinished} unfinished` : `Resume (${control.unfinished} left)`;
}

/** Title and confirm button of the resume dialog, in the words of the control that opened it. */
export function resumeDialogLabels(control: Pick<RunControl, "phase" | "canResume" | "unfinished">): { title: string; confirm: string } {
  return control.phase === "finished" ? { title: `${resumeButtonLabel(control)}?`, confirm: "Retry" } : { title: "Resume this run?", confirm: "Resume" };
}

/** Tooltip of the "failed before" chip in the Pending lane. */
export function pendingPriorNote(item: Pick<PendingItem, "lastPriorInterrupted" | "lastPriorFailureClass">): string {
  if (item.lastPriorInterrupted) return "Stopped earlier. Continues from its finished holes.";
  return item.lastPriorFailureClass ? `Last failure: ${item.lastPriorFailureClass}` : "No failure class recorded";
}

/** Whether the Resume button shows, and the wait sentence to show instead when a course of a dead driver still runs. */
export function resumeOffer(control: Pick<RunControl, "canResume" | "resumeWait">): { show: boolean; wait: string | null } {
  const wait = control.resumeWait ?? null;
  return { show: control.canResume && wait === null, wait };
}

/** The one line the run bar shows in place of "Run the list" when the start is blocked only by the upload root or the drive; null otherwise.
 *  `shownNote` is a line already on the bar; the same sentence is not shown twice. */
export function startBlockLine(control: Pick<RunControl, "startBlocked" | "startRootBlocked">, shownNote: string | null): string | null {
  const s = control.startBlocked;
  return control.startRootBlocked === true && s !== null && s !== shownNote ? s : null;
}

/** Next to the "Pausing" chip: how many courses still run. No time promise. */
export function pausingText(running: number): string {
  if (running <= 0) return "Finishing up.";
  return `${running} ${running === 1 ? "course" : "courses"} still running. No new course starts.`;
}

/** Which of Pause and Stop show, and whether Pause asks first (a run that the console cannot resume). */
export function controlButtons(control: Pick<RunControl, "phase" | "canPause" | "canStop" | "resumable">): {
  pause: boolean;
  stop: boolean;
  pauseAsksFirst: boolean;
} {
  return { pause: control.canPause && control.phase !== "pausing", stop: control.canStop, pauseAsksFirst: !control.resumable };
}

/** The Pending lane chip: amber "continues" for a course cut off by a stop, red "failed before" otherwise; null with no prior attempt. */
export function pendingChip(
  item: Pick<PendingItem, "priorAttempts" | "lastPriorInterrupted" | "lastPriorFailureClass">
): { text: string; tone: "amber" | "red"; title: string } | null {
  if (item.priorAttempts <= 0) return null;
  const title = pendingPriorNote(item);
  return item.lastPriorInterrupted
    ? { text: "continues", tone: "amber", title }
    : { text: `failed before ×${item.priorAttempts}`, tone: "red", title };
}

/** Status cell of the attempts table: an interrupted row reads "cut off by a stop" (neutral); others show the raw status. */
export function attemptStatusView(row: Pick<AttemptRow, "status" | "interrupted">): { text: string; muted: boolean } {
  return row.interrupted ? { text: "cut off by a stop", muted: true } : { text: row.status, muted: false };
}

/** The Resume request: it carries the upload choice the page showed. Null while that fact is unknown, so Resume cannot fire without it. */
export const resumeRequest = (run: string, upload: { on: boolean; removeLocal: boolean; drive?: boolean } | undefined): ControlRequest | null =>
  upload === undefined ? null : { run, action: "resume", upload };

/** Resume stays locked in the 30 s window after an accepted resume, until the run reads "running". */
export function resumeLocked(windowOpen: boolean, phase: RunPhase): boolean {
  return windowOpen && phase !== "running";
}

/** The filter to apply: the interrupted filter falls back to "all" when no such row is left. */
export function effectiveFilter(filter: CompletedFilter, counts: Record<CompletedFilter, number>): CompletedFilter {
  return filter === "interrupted" && counts.interrupted === 0 ? "all" : filter;
}

/** The fast-poll deadline, only for the run it was set for; else 0. */
export function fastUntilFor(state: { run: string; until: number } | null, runId: string | null): number {
  return state && state.run === runId ? state.until : 0;
}

/** "Name: 3 of 18 holes" for the stop dialog; holes finished in this attempt or kept from an earlier one. */
export function courseProgressText(card: Pick<CurrentCard, "key" | "name"> & { holes: Pick<HoleProgress, "expected" | "done" | "kept"> }): string {
  const finished = new Set([...card.holes.done, ...card.holes.kept]).size;
  const of = card.holes.expected === null ? "" : ` of ${card.holes.expected}`;
  return `${card.name ?? shortKey(card.key)}: ${finished}${of} holes`;
}

/** The sentence and optional detail of a refused control request (any body; unknown shapes fall back to the status). */
export function controlFailure(status: number, body: unknown): { error: string; detail: string | null } {
  const o = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const error = typeof o.error === "string" && o.error ? o.error : `HTTP ${status}`;
  const detail = typeof o.detail === "string" && o.detail ? o.detail : null;
  return { error, detail };
}

/** Rows drawn per lane. */
export const MAX_ROWS = 200;

/** The first `max` items and how many were left out. */
export function capRows<T>(items: T[], max: number = MAX_ROWS): { shown: T[]; more: number } {
  return { shown: items.slice(0, max), more: Math.max(0, items.length - max) };
}

const MAX_HOLE_CELLS = 99;

export interface HoleCell {
  number: number;
  state: "done" | "kept" | "empty";
}

/** Cells 1..max(expected ?? 18, highest hole seen). A hole in both lists counts as done. */
export function holeCells(holes: Pick<HoleProgress, "expected" | "done" | "kept">): HoleCell[] {
  const seen = Math.max(0, ...holes.done, ...holes.kept);
  const max = Math.min(MAX_HOLE_CELLS, Math.max(holes.expected ?? 18, seen));
  const done = new Set(holes.done);
  const kept = new Set(holes.kept);
  return Array.from({ length: max }, (_, i) => {
    const number = i + 1;
    return { number, state: done.has(number) ? "done" : kept.has(number) ? "kept" : "empty" };
  });
}

const STAGE_CLASS: Record<string, string> = {
  done: "border-emerald-500 bg-emerald-500 text-white",
  running: "animate-pulse border-sky-500 bg-sky-500 text-white",
  waiting: "border-border bg-muted text-muted-foreground",
  skipped: "border-amber-500 bg-amber-500/20 text-amber-700 dark:text-amber-300",
  off: "border-border/40 bg-transparent text-muted-foreground/40",
  kept: "border-emerald-500 text-emerald-700 dark:text-emerald-300",
};

/** CSS classes for a stage cell; an unknown state looks like "waiting". */
export function stageClass(state: string): string {
  return STAGE_CLASS[state] ?? STAGE_CLASS.waiting;
}

/** The hover and screen reader text of a stage chip: "name: state" and the time; a kept step says where its result is from. */
export function stageTitle(s: StageCell): string {
  if (s.state === "kept") return `${s.name}: kept from an earlier attempt`;
  return `${s.name}: ${s.state}${s.seconds === null ? "" : `, ${formatDuration(s.seconds)}`}`;
}

/** The facts line(s) under a hole map: styled counts, unstyled classes, centerline source, lowest confidence. */
export function mapFacts(f: {
  styled: Record<string, number>;
  unstyled: { cls: string; count: number }[];
  centerlineSource: string | null;
  lowest: { cls: string; value: number } | null;
}): string[] {
  const styled = Object.entries(f.styled)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cls, n]) => `${cls} ${n}`);
  const lines = [styled.length > 0 ? styled.join(", ") : "no shapes"];
  if (f.unstyled.length > 0) lines.push(`also: ${f.unstyled.map((u) => `${u.cls} ${u.count}`).join(", ")}`);
  lines.push(`centerline: ${f.centerlineSource ?? "none"}`);
  lines.push(f.lowest ? `lowest confidence ${f.lowest.value.toFixed(2)} (${f.lowest.cls})` : "confidence: none");
  return lines;
}

/** The drill-down url of one course. The one place that builds it. */
export function courseHref(runId: string, key: string, hole?: number): string {
  const base = `/local/pipeline/course/${encodeURIComponent(key)}?run=${encodeURIComponent(runId)}`;
  return hole === undefined ? base : `${base}&hole=${hole}`;
}

const TIMING_ORDER = ["fetch", "infer", "geom", "refine", "model", "conf"];

function timingName(key: string): string {
  return key.endsWith("_s") ? key.slice(0, -2) : key;
}

/** "fetch 1.7s · infer 0.7s": model step times in a stable order; unknown steps follow, alphabetically. */
export function timingFacts(timings: Record<string, number>): string {
  const rank = (name: string) => {
    const i = TIMING_ORDER.indexOf(name);
    return i === -1 ? TIMING_ORDER.length : i;
  };
  return Object.entries(timings)
    .map(([k, v]) => ({ name: timingName(k), v }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
    .map(({ name, v }) => `${name} ${v.toFixed(1)}s`)
    .join(" · ");
}

/** Consecutive findings with the same tier form one group; the given order is kept. */
export function groupQcFindings(findings: QcFindingRow[]): { tier: string; items: QcFindingRow[] }[] {
  const groups: { tier: string; items: QcFindingRow[] }[] = [];
  for (const f of findings) {
    const last = groups[groups.length - 1];
    if (last && last.tier === f.tier) last.items.push(f);
    else groups.push({ tier: f.tier, items: [f] });
  }
  return groups;
}
