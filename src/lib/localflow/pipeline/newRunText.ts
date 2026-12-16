// newRunText.ts — pure: the plain sentences and prefills of the "New run" dialog. Client-safe.

import { DRIVE_NOT_BUILT, RESUME_RETRY_DRIVE_LINE, RESUME_RETRY_LINE, runUploadSentence, uploadOnLine } from "./archiveText";
import type { NewRunPlan, RunListEntry } from "./types";

export const NO_TEMPLATE_TEXT = "No run with a usable start record exists yet, so there are no settings to copy.";
export const RETRY_TEXT = "A half-made folder from an earlier try exists and will be used.";
const NOT_COPIED = { limit: "Not copied: the course limit", shards: "Not copied: the shard filter" } as const;

export const UPLOAD_LABEL = "Upload each finished course to the private archive, and check every file";
export const REMOVE_LABEL = "Then remove the course's local files. Courses that need review stay on this Mac.";
export const REMOVE_WARNING = "A removed course cannot be opened on the map or run again until it is brought back. Bringing a course back is not built yet.";
export const UPLOAD_NOT_SET_UP = "Upload is not set up on this console.";

export const DRIVE_LABEL = "Move each finished course to the attached drive";
export const DRIVE_NOTE = `Each course is copied to the drive, checked, then removed from this Mac. ${DRIVE_NOT_BUILT}`;
/** Why the drive box is off, by the reason the runs answer gives. */
export const DRIVE_INVALID = "The drive folder set where the console was started is not a usable folder path.";
export const DRIVE_HINT = { unset: "No drive folder is set where the console was started.", missing: "The drive is not attached.", invalid: DRIVE_INVALID } as const;
export const DRIVE_COPY_HINT = "The copied run moved courses to a drive, but the drive is not ready. This run would keep its files on this Mac.";

/** The drive box is off while busy, while the upload is ticked, or when the drive is not ready and the box is not ticked (a ticked box can always be unticked). */
export const driveBoxDisabled = (c: DestChoice, driveReady: boolean, busy: boolean): boolean => busy || c.upload || (!driveReady && !c.drive);

/** True when the copied run moved to a drive but the drive is not ready, so the new run starts with every box off. */
export const showDriveCopyHint = (copiedDrive: boolean, driveReady: boolean): boolean => copiedDrive && !driveReady;

/** The three destination boxes of the New run form. The drive and the upload exclude each other; removing local files needs the upload. */
export interface DestChoice {
  upload: boolean;
  removeLocal: boolean;
  drive: boolean;
}

/** The boxes after one box changed: ticking the drive clears the upload boxes, ticking the upload clears the drive, unticking the upload clears its remove box. */
export function chooseDest(c: DestChoice, box: "upload" | "removeLocal" | "drive", on: boolean): DestChoice {
  if (box === "drive") return on ? { upload: false, removeLocal: false, drive: true } : { ...c, drive: false };
  if (box === "upload") return on ? { upload: true, removeLocal: c.removeLocal, drive: false } : { ...c, upload: false, removeLocal: false };
  return { ...c, removeLocal: on && c.upload };
}

/** What the Resume confirm says: empty for a run without upload (Resume stays one click). */
export function resumeConfirmLines(u: { on: boolean; removeLocal: boolean; drive?: boolean } | undefined, failedUploads = 0): string[] {
  const line = runUploadSentence(u);
  if (line === null) return [];
  if (u?.drive === true) return [line, DRIVE_NOT_BUILT, ...(failedUploads > 0 ? [RESUME_RETRY_DRIVE_LINE] : [])];
  return [line, ...(u?.removeLocal ? [REMOVE_WARNING] : []), ...(failedUploads > 0 ? [RESUME_RETRY_LINE] : [])];
}

/** The upload line of a new run's check (empty when upload is off). */
export const newRunUploadLines = (u: { on: boolean; removeLocal: boolean; drive?: boolean } | undefined): string[] =>
  u?.on ? [uploadOnLine(u.removeLocal, u.drive === true)] : [];

/** The lines of a check, in the order the dialog shows them. */
export function planLines(p: NewRunPlan): string[] {
  return [
    `New run: ${p.run}`,
    `Steps: ${p.steps.join(", ")}`,
    `Workers: ${p.workers}`,
    ...(p.timeoutMin === null ? [] : [`Time limit per course: ${p.timeoutMin} minutes`]),
    ...(p.pictureYear === null ? [] : [`Picture year: ${p.pictureYear} (fixed for this run)`]),
    ...p.notCopied.map((n) => NOT_COPIED[n]),
    ...(p.freeGiB === null ? [] : [`Free disk: ${p.freeGiB} GiB`]),
    ...newRunUploadLines(p.upload),
    ...(p.retry ? [RETRY_TEXT] : []),
  ];
}

/** The folder a new run starts with: the first segment of a two-segment template id, else empty. */
export const folderPrefill = (templateId: string): string => (templateId.includes("/") ? templateId.split("/")[0] : "");

/** The run the dialog copies from at first: the open run when usable, else the first usable run, else null. */
export function defaultTemplate(runs: RunListEntry[], open: string | null): string | null {
  return runs.find((r) => r.id === open && r.canCopy)?.id ?? runs.find((r) => r.canCopy)?.id ?? null;
}
