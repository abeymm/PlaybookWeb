// archiveText.ts — pure: the words of the upload and removal facts on the board and the course page. Client-safe.

import { localTime } from "./format";
import type { HeldState } from "./archiveTypes";
import type { ArchiveTotals, ArchiveWhere, BoardArchive, CourseArchive, DriveReason, SummarySources } from "./types";

/** `tone` picks the colour (a key of STATUS_CLASS): ok, paused (amber), failed (red), stopped (neutral). */
export interface ArchiveChip {
  text: string;
  tone: "ok" | "paused" | "failed" | "stopped";
}

/** The chips of one board row: one for the upload state (none for "none") and a warning when removal was not finished. */
export function archiveChips(a: Pick<BoardArchive, "upload" | "local" | "keptForReview" | "removalIncomplete" | "held" | "where">): ArchiveChip[] {
  const chips: ArchiveChip[] = [];
  const done = a.where === "drive" ? "Moved to the drive" : "Uploaded";
  if (a.upload === "held" && a.held) chips.push({ text: heldHeading(a.held), tone: "paused" });
  if (a.upload === "uploaded") {
    chips.push({ text: a.local === "removed" ? `${done} · local files removed` : a.keptForReview ? `${done} · kept for review` : done, tone: "ok" });
  } else if (a.upload === "changed") chips.push({ text: a.where === "drive" ? "Changed since the move" : "Changed since upload", tone: "paused" });
  else if (a.upload === "failed") chips.push({ text: a.where === "drive" ? "Move failed" : "Upload failed", tone: "failed" });
  else if (a.upload === "trial") chips.push({ text: "Trial only", tone: "stopped" });
  if (a.removalIncomplete) chips.push({ text: "Removal not finished", tone: "paused" });
  return chips;
}

/** The heading and board chip of a held course. */
export const heldHeading = (h: HeldState): string =>
  h.ready ? "Upload held · new decisions, resume to apply" : h.why === "needs-review" ? "Upload held · waiting for your review" : "Upload held · no review result";

const HELD_END = "This attempt sent nothing to the archive.";
const HELD_EARLIER = "An earlier upload of this course is in the archive. It is not replaced.";

/** The course page lines of a held course; empty for any other course. */
export function heldLines(a: Pick<CourseArchive, "held"> | undefined | null): string[] {
  const h = a?.held;
  if (!h) return [];
  const end = h.earlierUpload === true ? [HELD_EARLIER, HELD_END] : [HELD_END];
  if (h.ready) return ["Your review decisions are newer than this attempt. Resume the run to apply them. The course is uploaded once the review is settled.", ...end];
  return h.why === "needs-review"
    ? ["This course needs your review. It is not uploaded until you have reviewed it.", "Review it, then resume the run. The resume applies your decisions and uploads the course once the review is settled.", ...end]
    : ["This course has no review result, so it is not uploaded. Run it again from the quality check step.", ...end];
}

const UNITS = ["B", "KiB", "MiB", "GiB", "TiB"];

/** "0 B", "1.5 KiB", "3.0 GiB"; "–" for null. */
export function formatBytes(bytes: number | null): string {
  if (bytes === null) return "–";
  let n = bytes;
  let u = 0;
  while (n >= 1024 && u < UNITS.length - 1) {
    n /= 1024;
    u += 1;
  }
  return u === 0 ? `${n} B` : `${n.toFixed(1)} ${UNITS[u]}`;
}

/** The one-line run total; null when no course has a push row or a receipt. */
export function totalsLine(t: ArchiveTotals): string | null {
  if (t.courses === 0) return null;
  const drive = t.where === "drive";
  const parts = drive
    ? [`Moved to the drive ${t.uploaded}`, `local files removed ${t.removed}`, `${formatBytes(t.bytesUploaded)} on the drive`, `${formatBytes(t.bytesOnMac)} still on this Mac`]
    : [`Uploaded ${t.uploaded}`, `local files removed ${t.removed}`, `${formatBytes(t.bytesUploaded)} uploaded`, `${formatBytes(t.bytesOnMac)} still on this Mac`];
  if (t.failed > 0) parts.push(`${t.failed} ${drive ? (t.failed === 1 ? "move" : "moves") : t.failed === 1 ? "upload" : "uploads"} failed`);
  return parts.join(" · ");
}

/** The panel at the top of a course page whose local files are gone. Says only what the console knows: the course was uploaded (or moved to the drive) and its files are not here. */
export function removedPanelText(pushedAt: string | null, where: ArchiveWhere = "archive"): string {
  const t = pushedAt === null ? Number.NaN : Date.parse(pushedAt);
  const on = Number.isFinite(t) ? ` on ${new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}` : "";
  if (where === "drive") return `This course was moved to the drive${on}. ${FILES_GONE} Hole maps and shapes cannot be shown. ${DRIVE_NOT_BUILT}`;
  return `This course was uploaded${on}. ${FILES_GONE} Hole maps and shapes cannot be shown. Bringing a course back from the archive is not built yet.`;
}

export const DRIVE_NOT_BUILT = "Opening a moved course on this page is not built yet.";

/** The course page's state word for an upload whose files are still here (the existing words for an upload). */
export const uploadStateText = (a: Pick<CourseArchive, "upload" | "keptForReview" | "where">): string => {
  const done = a.where === "drive" ? "Moved to the drive" : "Uploaded";
  return a.upload === "changed" ? (a.where === "drive" ? "Changed since the move" : "Changed since upload") : a.keptForReview ? `${done} · kept for review` : done;
};

/** The plain line for why a move to the drive failed. */
export const driveReasonText = (r: DriveReason): string =>
  r === "not-attached" ? "The drive was not attached." : r === "same-disk" ? "The drive folder is on this Mac's own disk." : r === "read-only" ? "The drive is read-only." : "The drive is full.";

/** "40 files · 2.0 KiB · DEEP_ARCHIVE · Dec 12, 12:00": only what is known; "" when nothing is. */
export function uploadFacts(a: Pick<CourseArchive, "files" | "bytes" | "storageClass" | "pushedAt">): string {
  return [
    a.files === null ? null : `${a.files} ${a.files === 1 ? "file" : "files"}`,
    a.bytes === null ? null : formatBytes(a.bytes),
    a.storageClass,
    a.pushedAt === null ? null : localTime(a.pushedAt),
  ].filter((p): p is string => p !== null).join(" · ");
}

/** Shown where the exit code or step times of an attempt would be, for an attempt that only retried the upload. */
export const UPLOAD_ONLY_LABEL = "Upload only";

const ONLY_UPLOAD_LINE = "This attempt only retried the upload. The steps were not run again.";

/** The notes of the upload facts: files the archive already had, and an attempt that only retried the upload. Empty when neither applies. */
export function uploadNotes(a: Pick<CourseArchive, "alreadyThere" | "uploadOnly" | "folderChanged" | "driveReason" | "where"> | undefined | null): string[] {
  const n = a?.alreadyThere ?? 0;
  const there = a?.where === "drive" ? "on the drive" : "in the archive";
  return [
    ...(a?.driveReason === undefined ? [] : [driveReasonText(a.driveReason)]),
    ...(n > 0 ? [`Already ${there}: ${n} ${n === 1 ? "file" : "files"}. Not sent again.`] : []),
    ...(a?.uploadOnly === true ? [ONLY_UPLOAD_LINE] : []),
    ...(a?.folderChanged === true ? ["The course's files changed during the upload retry. The next resume runs the course again."] : []),
  ];
}

export interface ExistsDifferentText {
  intro: string;
  names: string[];
  more: string | null;
  instruction: string;
  where: string;
}

/** The course page's words for an upload that sent nothing because the archive holds different files; null for any other outcome.
 *  `key` is the course key (the page shows it under the course name); it also names the course's folder in the archive. */
export function existsDifferentText(a: Pick<CourseArchive, "existsDifferent" | "different" | "differentFiles"> | undefined | null, key: string): ExistsDifferentText | null {
  if (a?.existsDifferent !== true) return null;
  const n = a.different;
  const names = a.differentFiles ?? [];
  const intro = n === undefined
    ? "Some files are already in the archive and are not the same. Nothing was replaced."
    : `${n} ${n === 1 ? "file is" : "files are"} already in the archive and ${n === 1 ? "is" : "are"} not the same. Nothing was replaced.`;
  const extra = n !== undefined && n > names.length ? n - names.length : 0;
  return {
    intro, names, more: extra > 0 && names.length > 0 ? `and ${extra} more` : null,
    instruction: "Delete these files in the archive, then resume. The resume retries only the upload while the course's files and your decisions are unchanged.",
    where: `They are in the archive folder named ${key}.`,
  };
}

/** The resume confirm's line for a run with upload on and a failed upload: no count, because the driver decides per course. */
export const RESUME_RETRY_LINE = "Courses whose upload failed are uploaded again. Their steps are not run again unless their files changed.";

/** "N failed uploads will be retried. Their steps are not run again."; empty for 0. */
export const retryUploadLines = (n: number, drive = false): string[] => {
  const what = drive ? "move" : "upload";
  return n > 0 ? [n === 1 ? `1 failed ${what} will be retried. Its steps are not run again.` : `${n} failed ${what}s will be retried. Their steps are not run again.`] : [];
};

/** The resume confirm's line for a drive run with a failed move. */
export const RESUME_RETRY_DRIVE_LINE = "Courses whose move to the drive failed are moved again. Their steps are not run again unless their files changed.";

/** The sources that are known, one line each. */
export function sourceLines(s: SummarySources): string[] {
  return [
    s.naipYear === null ? null : `Picture year: ${s.naipYear}`,
    s.cutoutYear === null ? null : `Cut-out picture year: ${s.cutoutYear}`,
    s.lidarYear === null ? null : `Lidar year: ${s.lidarYear}`,
    s.treeSource === null ? null : `Tree source: ${s.treeSource}`,
    s.demSource === null ? null : `Elevation source: ${s.demSource}`,
  ].filter((l): l is string => l !== null);
}

const FILES_GONE = "Its local files are not on this Mac.";
export const REMOVED_REASON = "This course was uploaded and its local files are not on this Mac. Run again is not possible until it is brought back.";
export const MISSING_REASON = "The course files are not on this Mac.";
/** The 404 text for hole, merged and final of a course whose local files are gone. */
export const GONE_404 = "local files are not on this Mac";

// One home for the upload sentences of the plan text, the new run text, the run header and the resume confirm.
export const UPLOAD_ON = "Upload: on.";
export const UPLOAD_ON_REMOVE = "Upload: on. Local files are removed after a checked upload.";
export const RUN_UPLOADS = "This run uploads each finished course.";
export const RUN_UPLOADS_REMOVES = "This run uploads each finished course and then removes its local files.";

export const DRIVE_ON = "Drive: on. Each finished course is copied to the drive, checked, then removed from this Mac.";
export const RUN_MOVES = "This run moves each finished course to the drive and then removes its local files.";

/** The upload line of a plan or a new run's check, from its choices. */
export const uploadOnLine = (removeLocal: boolean, drive = false): string => (drive ? DRIVE_ON : removeLocal ? UPLOAD_ON_REMOVE : UPLOAD_ON);

/** The one short sentence about a run's upload choice; null for a run without upload. */
export const runUploadSentence = (u: { on: boolean; removeLocal: boolean; drive?: boolean } | undefined): string | null =>
  u?.on ? (u.drive === true ? RUN_MOVES : u.removeLocal ? RUN_UPLOADS_REMOVES : RUN_UPLOADS) : null;

/** True when a course's local folder is known to be gone (removed after upload, or missing). Unknown archive facts count as not gone. */
export const folderGone = (a: { local: string } | undefined | null): boolean => a?.local === "removed" || a?.local === "missing";
