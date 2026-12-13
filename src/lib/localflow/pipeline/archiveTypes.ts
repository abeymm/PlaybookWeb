// archiveTypes.ts — the upload and removal types of the pipeline console (moved out of types.ts to keep it short). Client-safe.

import type { FinalCleanup } from "./types";

// ---- upload archive ---------------------------------------------------------------------------
// The batch driver can upload a finished course folder to a private archive and then remove the local folder.
// Nothing here carries a vendor id, a bucket name, the archive path, a hash or the receipt's file list.

export type PushResult =
  | "ok" | "dry-run" | "upload-failed" | "verify-failed" | "refused" | "marker-failed" | "receipt-failed" | "skipped-no-verdict" | "folder-changed" | "exists-different";

/** The ledger row's `push` object, bounded. The driver's `error` text is never read. */
export interface PushRecord {
  result: PushResult;
  files: number | null;
  bytes: number | null;
  storageClass: string | null;
  seconds: number | null;
  keptForReview: boolean;
  /** Removal of the local folder was asked for after this upload. Whether it happened is read from the disk. */
  removeLocal: boolean;
  /** Course files not sent because the archive already had them with the same bytes (absent when the driver did not say). */
  alreadyThere?: number;
  /** Exists-different only: how many archive files differ, and up to 20 of their names (relative to the course folder). */
  different?: number;
  differentFiles?: string[];
}

export interface SummarySources {
  naipYear: number | null;
  lidarYear: number | null;
  cutoutYear: number | null;
  treeSource: string | null;
  demSource: string | null;
}

/** The ledger row's `summary` object, bounded. `relevance` has the shape of the final file's cleanup record. */
export interface CourseSummary {
  name: string | null;
  holes: number | null;
  holeFiles: number | null;
  verdict: string | null;
  guardSetVersion: string | null;
  perTier: Record<string, number>;
  perCode: Record<string, number>;
  needsReview: boolean | null;
  openItems: number | null;
  sources: SummarySources;
  relevance: FinalCleanup | null;
  featureCounts: Record<string, number>;
  folderBytes: number | null;
  folderFiles: number | null;
}

/** none: nothing uploaded. trial: only a dry run. uploaded: a receipt matches the newest ok result. changed: the course ran again
 *  after the upload. failed: the newest result's upload failed. */
export type UploadState = "none" | "trial" | "uploaded" | "changed" | "failed";
/** present: the folder exists (or there is nothing to say). removed: gone after an upload. missing: gone, never uploaded. */
export type LocalState = "present" | "removed" | "missing";

export interface CourseArchive {
  upload: UploadState;
  local: LocalState;
  keptForReview: boolean;
  removalAsked: boolean;
  /** Removal was asked, the course is not kept for review, and the folder is still there. */
  removalIncomplete: boolean;
  /** From the receipt (uploaded or changed); else null. */
  files: number | null;
  bytes: number | null;
  storageClass: string | null;
  pushedAt: string | null;
  /** From the newest row that has a push: files not sent again. Present only when the driver gave a number. */
  alreadyThere?: number;
  /** True when the newest attempt only retried the upload. Present only then. */
  uploadOnly?: true;
  /** True when the newest row that has a push says the course's files changed during an upload retry. Present only then. */
  folderChanged?: true;
  /** True when the newest row that has a push says the archive already holds different files (nothing was sent). Present only then. */
  existsDifferent?: true;
  /** From that push: the true count of different files and up to 20 names, each as the parser kept it. Present only when given. */
  different?: number;
  differentFiles?: string[];
}

/** The part of CourseArchive the board shows, plus the hole count (from the saved summary, for a course whose timing file is gone). */
export interface BoardArchive {
  upload: UploadState;
  local: LocalState;
  keptForReview: boolean;
  removalIncomplete: boolean;
  holes: number | null;
}

export interface ArchiveTotals {
  /** Courses with a push row or a receipt. The page shows the totals line only when this is above 0. */
  courses: number;
  uploaded: number;
  /** Courses whose local folder is gone after an upload. */
  removed: number;
  /** Sum of the receipts' `bytes`. */
  bytesUploaded: number;
  /** Sum of the saved folder sizes of those courses whose folder still exists. */
  bytesOnMac: number;
  failed: number;
}
