// holes.ts — pure: which hole files were written during this attempt and which are older (kept).

import type { HoleProgress } from "./types";

const HOLE_FILE = /^(\d{2})\.json$/;

/** True when a file written at `mtimeMs` was written during the attempt that started at `attemptStartedMs`. */
export const writtenDuringAttempt = (mtimeMs: number, attemptStartedMs: number): boolean => mtimeMs >= attemptStartedMs;

/** Split hole files into `done` (mtime at/after the attempt start) and `kept` (older), both sorted. */
export function holeProgress(entries: { name: string; mtimeMs: number }[], attemptStartedMs: number, expected: number | null): HoleProgress {
  const done: HoleStamp[] = [];
  const kept: HoleStamp[] = [];
  for (const e of entries) {
    const m = HOLE_FILE.exec(e.name);
    if (!m || Number(m[1]) < 1) continue;
    (writtenDuringAttempt(e.mtimeMs, attemptStartedMs) ? done : kept).push({ hole: Number(m[1]), mtimeMs: e.mtimeMs });
  }
  const asc = (a: number, b: number): number => a - b;
  return {
    expected, done: done.map((s) => s.hole).sort(asc), kept: kept.map((s) => s.hole).sort(asc),
    lastHole: newest(done), lastKeptHole: newest(kept),
  };
}

interface HoleStamp { hole: number; mtimeMs: number }

/** The hole with the newest write time; a tie goes to the higher number; null for none. */
function newest(stamps: HoleStamp[]): number | null {
  const best = stamps.reduce<HoleStamp | null>((b, s) => (b === null || s.mtimeMs > b.mtimeMs || (s.mtimeMs === b.mtimeMs && s.hole > b.hole) ? s : b), null);
  return best?.hole ?? null;
}
