// holes.ts — pure: which hole files were written during this attempt and which are older (kept).

import type { HoleProgress } from "./types";

const HOLE_FILE = /^(\d{2,3})\.json$/;

/** Split hole files into `done` (mtime at/after the attempt start) and `kept` (older), both sorted. */
export function holeProgress(entries: { name: string; mtimeMs: number }[], attemptStartedMs: number, expected: number | null): HoleProgress {
  const done: number[] = [];
  const kept: number[] = [];
  for (const e of entries) {
    const m = HOLE_FILE.exec(e.name);
    if (!m) continue;
    (e.mtimeMs >= attemptStartedMs ? done : kept).push(Number(m[1]));
  }
  const asc = (a: number, b: number): number => a - b;
  return { expected, done: done.sort(asc), kept: kept.sort(asc) };
}
