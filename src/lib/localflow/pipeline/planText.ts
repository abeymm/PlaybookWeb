// planText.ts — pure: the plain sentences of the "Run the list" dialog.

import type { PlanResponse } from "./types";

export const NOTHING_TO_RUN = "Nothing to run. Every course in the list is done or skipped.";

/** "Start 1 course" / "Start 12 courses". */
export const startLabel = (n: number): string => `Start ${n} ${n === 1 ? "course" : "courses"}`;

/** The summary sentences; the optional ones appear only when their number is not zero. */
export function planSummary(p: PlanResponse): string[] {
  const { fresh, failedBefore, cutOff } = p.counts;
  const lines = [`Work list: ${p.rows} courses.`, `Already done: ${p.done}.`];
  lines.push(p.toRun > 0 ? `To run now: ${p.toRun} (new ${fresh}, failed before ${failedBefore}, cut off ${cutOff})` : `To run now: 0`);
  if (p.skipped > 0) lines.push(`Skipped (cannot run): ${p.skipped}`);
  if (p.beyondLimit > 0) lines.push(`Held back by the run's limit: ${p.beyondLimit}`);
  if (p.rows - p.inScope > 0) lines.push(`Outside the run's shard filter: ${p.rows - p.inScope}`);
  return lines;
}

export const SETTINGS_NOTE = "Settings are the ones of this run's last start.";
