// rerunText.ts — pure: the fixed words of the "Run again" dialog, and the fixed page texts for a driver refusal.
// A refusal line of the driver (`batch_us refused: <reason>`) is never passed on: the reason picks one of these sentences.

import { MISSING_REASON } from "./archiveText";
import type { PlanResponse } from "./types";

export const RERUN_INTRO = "This step and every later step run again. Earlier steps keep their results. No model work is done: saved model results are reused. The last finished result is kept as a safety copy.";
export const RERUN_STARTED = "Started.";
export const RERUN_GENERIC_REFUSAL = "The driver refused this. Nothing was started.";
export const NO_RERUN_YET = "The pipeline code on this Mac does not have Run again yet.";

/** Next to "Run again…" for a course whose upload failed (run with upload on): a resume goes straight to the upload only when the files are unchanged. */
export const UPLOAD_RETRY_NOTE = "A resume retries only the upload when the files have not changed. Use Run again to run the steps again first.";

export const PENDING_NOTE = "A failed or stopped run-again stays pending; the next start tries it again.";

const NOT_FINISHED = "This course has not finished yet. Use Run the list… instead.";
const BAD_STEP = "This step cannot be used for this run.";
const NOT_IN_LIST = "This course is not in the run's list or cannot run.";
const PENDING = "A run-again is pending that this start cannot continue. See the runbook.";
const BAD_KEYS = "Choose between 1 and 10 different courses.";

/** The driver's exact refusal reasons (the text after `batch_us refused: `) and the fixed page text of each. Matched whole, never by words. */
const REFUSALS = new Map<string, string>([
  ["a course has not finished; start the list instead", NOT_FINISHED],
  ["that stage cannot start a run-again", BAD_STEP],
  ["that stage is not in this run's stage list", BAD_STEP],
  ["a key is not in the work list", NOT_IN_LIST],
  ["a listed course cannot run (its class is not a run class)", NOT_IN_LIST],
  ["a pending run-again needs a stage this start does not include", PENDING],
  ["a run-again record cannot be read", PENDING],
  ["a run-again record names an unknown stage", PENDING],
  ["no keys were given", BAD_KEYS],
  ["at most 50 keys", BAD_KEYS],
  ["a key is not a course key", BAD_KEYS],
  ["a key is listed twice", BAD_KEYS],
  ["--only-keys must come before the -- separator; nothing was started", RERUN_GENERIC_REFUSAL],
  ["--rerun-from must come before the -- separator; nothing was started", RERUN_GENERIC_REFUSAL],
  // The driver's start refusals about the drive (whole lines, no prefix word): fixed page text, the folder is never shown.
  ["batch refused to start: the drive is not attached.", "The drive is not attached. Attach it, then start again."],
  ["batch refused to start: the drive folder is on the same disk as the run.", "The drive folder is on this Mac's own disk. Choose a folder on the attached drive."],
  ["batch refused to start: the drive is read-only.", "The drive is read-only."],
  ["batch refused to start: the drive is full.", "The drive is full."],
]);

const REFUSAL_LINE = /^batch_us refused: ?(.*)$/;
/** The driver's refusal for course files that are not on this machine: `batch_us refused: the local files of N course(s) are not on this machine (...): <keys>`.
 *  Matched on its start only; the rest (the reason words, the key list) is never shown: the answer is the fixed sentence. */
const FOLDERS_GONE_LINE = /^batch_us refused: the local files of /;

/** The driver's refusal of upload (or a move to the drive) with a fetch-only pass (`--stages seed`): `batch_us refused: --push-root|--drive-root is not possible with a fetch-only pass (...): ...`. Matched on its start only. */
const FETCH_ONLY_LINE = /^batch_us refused: --push-root is not possible with a fetch-only pass/;
const FETCH_ONLY_DRIVE_LINE = /^batch_us refused: --drive-root is not possible with a fetch-only pass/;
export const FETCH_ONLY_REASON = "This run only fetches source files, so it cannot upload. Start it without upload.";
export const FETCH_ONLY_DRIVE_REASON = "This run only fetches source files, so it cannot move courses to the drive. Start it without the drive.";

/** The fixed page text for the first line of driver output that is a known refusal reason (exact match, with or without the `batch_us refused: ` prefix).
 *  An unknown `batch_us refused:` line gives the generic text when `generic`, else null; no such line gives null. */
export function driverRefusalText(output: string, generic = true): string | null {
  let unknown = false;
  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (FOLDERS_GONE_LINE.test(line)) return MISSING_REASON;
    if (FETCH_ONLY_LINE.test(line)) return FETCH_ONLY_REASON;
    if (FETCH_ONLY_DRIVE_LINE.test(line)) return FETCH_ONLY_DRIVE_REASON;
    const m = REFUSAL_LINE.exec(line);
    const known = REFUSALS.get(m === null ? line : m[1]);
    if (known !== undefined) return known;
    if (m !== null) unknown = true;
  }
  return unknown && generic ? RERUN_GENERIC_REFUSAL : null;
}

/** The one line a run-again check shows when the run uploads; null when it does not. */
export function rerunUploadLine(u: PlanResponse["upload"]): string | null {
  if (u === undefined) return null;
  if (u.drive === true) return "This run moves each finished course to the drive: the course is moved again when it finishes. Its local files are then removed unless it needs review.";
  return `This run uploads: the course is uploaded again when it finishes.${u.removeLocal ? " Its local files are then removed unless it needs review." : ""}`;
}

/** "Steps that will run: a, b, c"; null when the answer names no step. */
export function stepsLine(plan: Pick<PlanResponse, "rerun">): string | null {
  const stages = plan.rerun?.stages ?? [];
  return stages.length === 0 ? null : `Steps that will run: ${stages.join(", ")}`;
}

/** The course line of the check answer: the driver's name for it, else the page's own name, else a plain stand-in. */
export const courseLine = (plan: Pick<PlanResponse, "shown">, pageName: string | null): string => plan.shown[0]?.name ?? pageName ?? "Name not known";
