// newRunText.ts — pure: the plain sentences and prefills of the "New run" dialog. Client-safe.

import { RESUME_RETRY_LINE, runUploadSentence, uploadOnLine } from "./archiveText";
import type { NewRunPlan, RunListEntry } from "./types";

export const NO_TEMPLATE_TEXT = "No run with a usable start record exists yet, so there are no settings to copy.";
export const RETRY_TEXT = "A half-made folder from an earlier try exists and will be used.";
const NOT_COPIED = { limit: "Not copied: the course limit", shards: "Not copied: the shard filter" } as const;

export const UPLOAD_LABEL = "Upload each finished course to the private archive, and check every file";
export const REMOVE_LABEL = "Then remove the course's local files. Courses that need review stay on this Mac.";
export const REMOVE_WARNING = "A removed course cannot be opened on the map or run again until it is brought back. Bringing a course back is not built yet.";
export const UPLOAD_NOT_SET_UP = "Upload is not set up on this console.";

/** What the Resume confirm says: empty for a run without upload (Resume stays one click). */
export function resumeConfirmLines(u: { on: boolean; removeLocal: boolean } | undefined, failedUploads = 0): string[] {
  const line = runUploadSentence(u);
  return line === null ? [] : [line, ...(u?.removeLocal ? [REMOVE_WARNING] : []), ...(failedUploads > 0 ? [RESUME_RETRY_LINE] : [])];
}

/** The upload line of a new run's check (empty when upload is off). */
export const newRunUploadLines = (u: { on: boolean; removeLocal: boolean } | undefined): string[] =>
  u?.on ? [uploadOnLine(u.removeLocal)] : [];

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
