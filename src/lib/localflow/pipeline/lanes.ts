// lanes.ts — pure: turn run.json + ledger rows + markers into the three lanes of the board.
// Rules, per key: a marker wins (Current); else a key in this start's list with no row from this start is Pending;
// else the newest ledger row makes it Completed; else a key in run.skipped is a Completed skip.

import type { LedgerRow } from "./ledger";
import type { Marker, RunFile } from "./runfile";
import type { BoardCounts, BoardEta, CompletedItem, CurrentCard, HoleProgress, PendingItem, StageCell } from "./types";

export interface Facts {
  name: string | null;
  state: string | null;
  stages: StageCell[];
  holes: HoleProgress;
}

export interface BoardInput {
  run: RunFile | null;
  /** Ledger rows in file order (the last row of a key is its newest). */
  rows: LedgerRow[];
  markers: Marker[];
  driverAlive: boolean;
  /** Epoch milliseconds. */
  now: number;
  facts: (key: string) => Facts;
  /** Keys of courses held for review whose owner decisions are newer than the held attempt: a resumed batch runs them (like a failed one). */
  readyHeld?: ReadonlySet<string>;
}

export interface Board {
  pending: PendingItem[] | null;
  current: CurrentCard[];
  completed: CompletedItem[];
  counts: BoardCounts;
  eta: BoardEta;
}

/** True for a row cut off by a stop: status "failed" with failure class "interrupted". */
export const isInterrupted = (status: string, failureClass: string | null): boolean => status === "failed" && failureClass === "interrupted";

/** True for a row of a failed or refused upload: status "failed" with failure class "push-failed" or "push-refused". */
export const isPushFailed = (status: string, failureClass: string | null): boolean => status === "failed" && (failureClass === "push-failed" || failureClass === "push-refused");

const ms = (t: string | null): number => (t === null ? Number.NaN : Date.parse(t));

function groupRows(rows: LedgerRow[]): Map<string, LedgerRow[]> {
  const byKey = new Map<string, LedgerRow[]>();
  for (const r of rows) byKey.set(r.key, [...(byKey.get(r.key) ?? []), r]);
  return byKey;
}

function currentCard(m: Marker, input: BoardInput): CurrentCard {
  const f = input.facts(m.key);
  const elapsed = (input.now - ms(m.started)) / 1000;
  return {
    key: m.key, name: f.name, state: f.state, attempt: m.attempt, startedAt: m.started,
    elapsedSeconds: Number.isFinite(elapsed) ? Math.max(0, elapsed) : 0,
    stalled: !input.driverAlive || input.run === null,
    stages: input.run === null ? [] : f.stages, holes: f.holes,
  };
}

/** True when a row's start time is at or after the run's latest start (false when either is unknown). */
export function startedAtOrAfter(rowStarted: string | null, runStartedAt: string | null): boolean {
  if (runStartedAt === null) return false;
  const start = ms(runStartedAt);
  const t = ms(rowStarted);
  return Number.isFinite(start) && Number.isFinite(t) && t >= start;
}

function fromThisStart(row: LedgerRow, run: RunFile | null): boolean {
  return startedAtOrAfter(row.started, run?.startedAt ?? null);
}

function pendingItem(key: string, position: number, prior: LedgerRow[], input: BoardInput): PendingItem {
  const f = input.facts(key);
  const last = prior[prior.length - 1];
  return {
    key, name: f.name, state: f.state, position, priorAttempts: prior.filter((r) => r.attempt >= 1).length,
    lastPriorStatus: last?.status ?? null, lastPriorFailureClass: last?.failureClass ?? null,
    lastPriorInterrupted: last !== undefined && isInterrupted(last.status, last.failureClass),
  };
}

function completedFromRow(row: LedgerRow, input: BoardInput, inToRun: boolean): CompletedItem {
  const f = input.facts(row.key);
  const thisStart = fromThisStart(row, input.run);
  const failed = row.status === "failed";
  return {
    key: row.key, name: f.name, state: f.state, status: row.status, failureClass: row.failureClass, attempt: row.attempt,
    endedAt: row.ended, seconds: row.seconds, thisStart,
    mayRetry: failed && input.driverAlive && inToRun && thisStart,
    retryOnResume: (failed || input.readyHeld?.has(row.key) === true) && !input.driverAlive, interrupted: isInterrupted(row.status, row.failureClass),
    ...(row.rerunFrom === undefined ? {} : { rerunFrom: row.rerunFrom }), ...(row.uploadOnly === true ? { uploadOnly: true as const } : {}),
  };
}

function skippedItem(key: string, reason: string | null, input: BoardInput): CompletedItem {
  const f = input.facts(key);
  return {
    key, name: f.name, state: f.state, status: "skipped", failureClass: reason, attempt: 0, endedAt: null, seconds: null,
    thisStart: true, mayRetry: false, retryOnResume: false, interrupted: false,
  };
}

function sortCompleted(items: CompletedItem[]): CompletedItem[] {
  const t = (c: CompletedItem): number => (c.endedAt === null || !Number.isFinite(Date.parse(c.endedAt)) ? Number.NEGATIVE_INFINITY : Date.parse(c.endedAt));
  return items.map((c, i) => ({ c, i })).sort((a, b) => t(b.c) - t(a.c) || a.i - b.i).map((x) => x.c);
}

function countCompleted(items: CompletedItem[]): Pick<BoardCounts, "ok" | "failed" | "interrupted" | "skipped" | "other"> {
  const n = { ok: 0, failed: 0, interrupted: 0, skipped: 0, other: 0 };
  for (const c of items) {
    if (c.status === "ok") n.ok++;
    else if (c.interrupted) n.interrupted++;
    else if (c.status === "failed") n.failed++;
    else if (c.status === "skipped") n.skipped++;
    else n.other++;
  }
  return n;
}

function makeEta(completed: CompletedItem[], pending: PendingItem[] | null, current: number, workers: number | null): BoardEta {
  const ok = completed.filter((c) => c.status === "ok" && c.thisStart && c.seconds !== null && c.uploadOnly !== true);
  const mean = ok.length === 0 ? null : ok.reduce((s, c) => s + (c.seconds ?? 0), 0) / ok.length;
  const canRemain = mean !== null && workers !== null && workers > 0 && pending !== null;
  return { meanOkSeconds: mean, remainingSeconds: canRemain ? ((pending.length + current) * mean) / workers : null };
}

/** Build the board. Current always wins; Pending needs a run file. */
export function buildBoard(input: BoardInput): Board {
  const { run } = input;
  const byKey = groupRows(input.rows);
  const markerKeys = new Set(input.markers.map((m) => m.key));
  const toRun = run?.toRun ?? [];
  const toRunSet = new Set(toRun);

  const current = input.markers
    .map((m) => currentCard(m, input))
    .sort((a, b) => ms(a.startedAt) - ms(b.startedAt) || 0);

  const pending: PendingItem[] | null = run === null ? null : [];
  const completedRaw: CompletedItem[] = [];
  toRun.forEach((key, i) => {
    if (markerKeys.has(key)) return;
    const rows = byKey.get(key) ?? [];
    if (!rows.some((r) => fromThisStart(r, run))) pending?.push(pendingItem(key, i + 1, rows, input));
  });
  const pendingKeys = new Set(pending?.map((p) => p.key));
  for (const [key, rows] of byKey) {
    if (markerKeys.has(key) || pendingKeys.has(key)) continue;
    completedRaw.push(completedFromRow(rows[rows.length - 1], input, toRunSet.has(key)));
  }
  for (const s of run?.skipped ?? []) {
    if (markerKeys.has(s.key) || byKey.has(s.key) || pendingKeys.has(s.key)) continue;
    completedRaw.push(skippedItem(s.key, s.reason, input));
  }
  const completed = sortCompleted(completedRaw);
  const counts: BoardCounts = {
    toRun: run === null ? null : toRun.length, pending: pending === null ? null : pending.length, current: current.length,
    ...countCompleted(completed),
  };
  return { pending, current, completed, counts, eta: makeEta(completed, pending, current.length, run?.workers ?? null) };
}
