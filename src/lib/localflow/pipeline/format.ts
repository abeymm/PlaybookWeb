// format.ts — pure helpers for the pipeline board page (no React, no browser APIs). Unit-tested.

import type { BoardResponse, CompletedItem, HoleProgress, RunListItem } from "./types";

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

/** 2000 ms while the run is live or a card is current; else 10000 ms. */
export function pollMs(board: Pick<BoardResponse, "run" | "current"> | null): number {
  if (board && (board.run.live || board.current.length > 0)) return 2000;
  return 10000;
}

export type CompletedFilter = "all" | "ok" | "failed" | "skipped" | "other";

export function completedBucket(status: string): Exclude<CompletedFilter, "all"> {
  return status === "ok" || status === "failed" || status === "skipped" ? status : "other";
}

export function completedCounts(items: CompletedItem[]): Record<CompletedFilter, number> {
  const counts: Record<CompletedFilter, number> = { all: items.length, ok: 0, failed: 0, skipped: 0, other: 0 };
  for (const i of items) counts[completedBucket(i.status)] += 1;
  return counts;
}

export function filterCompleted(items: CompletedItem[], filter: CompletedFilter): CompletedItem[] {
  return filter === "all" ? items : items.filter((i) => completedBucket(i.status) === filter);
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
};

/** CSS classes for a stage cell; an unknown state looks like "waiting". */
export function stageClass(state: string): string {
  return STAGE_CLASS[state] ?? STAGE_CLASS.waiting;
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
