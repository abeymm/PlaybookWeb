// courseRowText.ts — pure: the words and filters of the board's course table.

import type { CourseRow, CourseStatus } from "./types";

export type CourseFilter = "all" | CourseStatus;

const LABEL: Record<CourseStatus, string> = {
  running: "Running", pending: "Pending", done: "Done", failed: "Failed", cutOff: "Cut off", skipped: "Skipped", other: "Other",
  notInThisStart: "In the list, not in this start",
};

export const statusLabel = (status: CourseStatus): string => LABEL[status];

/** Filter buttons in the order they are drawn. */
export const COURSE_FILTERS: { id: CourseFilter; label: string }[] = [
  { id: "all", label: "All" },
  ...(["running", "pending", "done", "failed", "cutOff", "skipped", "other", "notInThisStart"] as const).map((id) => ({ id, label: LABEL[id] })),
];

export function courseFilterCounts(rows: CourseRow[]): Record<CourseFilter, number> {
  const counts: Record<CourseFilter, number> = {
    all: rows.length, running: 0, pending: 0, done: 0, failed: 0, cutOff: 0, skipped: 0, other: 0, notInThisStart: 0,
  };
  for (const r of rows) counts[r.status] += 1;
  return counts;
}

/** Filters to draw: every one with rows, and All always. */
export function visibleFilters(counts: Record<CourseFilter, number>): CourseFilter[] {
  return COURSE_FILTERS.filter((f) => f.id === "all" || counts[f.id] > 0).map((f) => f.id);
}

/** The chosen filter, or "all" when no row of it is left. */
export const effectiveCourseFilter = (chosen: CourseFilter, counts: Record<CourseFilter, number>): CourseFilter => (counts[chosen] > 0 ? chosen : "all");

export const filterCourses = (rows: CourseRow[], filter: CourseFilter): CourseRow[] => (filter === "all" ? rows : rows.filter((r) => r.status === filter));

const CLASS_WORDS: Record<string, string> = {
  "RUN-degraded": "can run with gaps",
  "SKIP-needs-seed": "cannot run: seed points missing",
};

/** The note cells of a row, in order. `resumable`: the console can start the run again. */
export function courseNotes(row: CourseRow, resumable: boolean): string[] {
  const notes: string[] = [];
  switch (row.status) {
    case "failed":
      if (row.detail) notes.push(row.detail);
      if (row.mayRetry) notes.push("may retry");
      if (row.retryOnResume) notes.push("retries on resume");
      break;
    case "cutOff":
      if (resumable) notes.push("continues on resume");
      break;
    case "pending":
      if (row.priorInterrupted) notes.push("continues from its finished holes");
      else if (row.priorAttempts > 0) {
        notes.push(`failed before ×${row.priorAttempts}`);
        if (row.detail) notes.push(`last failure: ${row.detail}`);
      }
      break;
    case "notInThisStart":
      if (row.worklistClass && row.worklistClass !== "RUN") notes.push(CLASS_WORDS[row.worklistClass] ?? row.worklistClass);
      break;
    case "skipped":
    case "other":
      if (row.detail) notes.push(row.detail);
      break;
    default:
  }
  if (row.rerunFrom) notes.push(`run again from ${row.rerunFrom}`);
  if (row.thisStart === false && row.status !== "notInThisStart") notes.push("from an earlier start");
  return notes;
}
