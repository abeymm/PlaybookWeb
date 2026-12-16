// planText.ts — pure: the plain sentences of the "Run the list" dialog.

import { retryUploadLines, uploadOnLine } from "./archiveText";
import type { PlanResponse, PlanUpload } from "./types";

export const NOTHING_TO_RUN = "Nothing to run. Every course in the list is done or skipped.";

export const NOTHING_WITH_HELD = "Nothing to run. Every course in the list is done, skipped or waiting for your review.";

export const NOTHING_WITH_SETTINGS = "Nothing to run with this run's settings.";

/** The sentence for a plan with nothing to run: the settings one when rows are held back by the shard filter or the limit. */
export const nothingText = (p: PlanResponse): string =>
  p.rows - p.inScope > 0 || p.beyondLimit > 0 ? NOTHING_WITH_SETTINGS : (p.heldForReview ?? 0) > 0 ? NOTHING_WITH_HELD : NOTHING_TO_RUN;

/** "Start 1 course" / "Start 12 courses". */
export const startLabel = (n: number): string => `Start ${n} ${n === 1 ? "course" : "courses"}`;

/** The upload lines of a plan (empty when the start does not upload). */
export function uploadLines(u: PlanUpload | undefined): string[] {
  if (u === undefined) return [];
  const n = u.doneNotUploaded;
  const drive = u.drive === true;
  const notDone = drive
    ? (n === 1 ? "1 finished course was not moved to the drive. This start will not move it." : `${n} finished courses were not moved to the drive. This start will not move them.`)
    : (n === 1 ? "1 finished course was not uploaded. This start will not upload it." : `${n} finished courses were not uploaded. This start will not upload them.`);
  return [
    uploadOnLine(u.removeLocal, drive),
    ...(n > 0 ? [notDone] : []),
    ...retryUploadLines(u.uploadOnly ?? 0, drive),
  ];
}

/** The summary sentences; the optional ones appear only when their number is not zero. */
export function planSummary(p: PlanResponse): string[] {
  const { fresh, failedBefore, cutOff } = p.counts;
  const lines = [`Work list: ${p.rows} courses.`, `Already done: ${p.done}.`];
  lines.push(p.toRun > 0 ? `To run now: ${p.toRun} (new ${fresh}, failed before ${failedBefore}, cut off ${cutOff})` : `To run now: 0`);
  if ((p.pendingRerun ?? 0) > 0) lines.push(`Run again pending: ${p.pendingRerun}`);
  if (p.skipped > 0) lines.push(`Skipped (cannot run): ${p.skipped}`);
  if (p.beyondLimit > 0) lines.push(`Held back by the run's limit: ${p.beyondLimit}`);
  if (p.rows - p.inScope > 0) lines.push(`Outside the run's shard filter: ${p.rows - p.inScope}`);
  const held = p.heldForReview ?? 0;
  if (held > 0) lines.push(held === 1 ? "1 course waits for your review and is not started." : `${held} courses wait for your review and are not started.`);
  return [...lines, ...uploadLines(p.upload)];
}

export const SETTINGS_NOTE = "Settings are the ones of this run's last start.";
