// archive.ts — pure: the archive state of one course, from its ledger rows, its upload receipt and whether its local folder exists.
//
// Two different "ok"s: a row whose `status` is "ok" (the course finished) and a row whose `push.result` is "ok" (an upload was made).
// Rules, in this order:
//   upload  failed    the newest row THAT HAS a push has a failed result (rows after it without a push do not clear it); it wins over an older
//                     receipt and ends only with a later ok push or a receipt for a newer attempt
//           uploaded  a receipt exists, its attempt has an ok push row, and it equals the attempt of the newest finished (status ok) row
//           changed   a receipt with such an ok push row exists and a newer finished row exists
//           trial     no receipt and the newest push row is a dry run
//           none      anything else (a receipt for no finished row, or for a later attempt than any, matches nothing)
//   local   present   the folder exists, or there is nothing to say (no finished row)
//           removed   no folder and the upload is "uploaded"
//           missing   no folder, not uploaded, and a finished row exists
//   keptForReview, removalAsked: from the newest row whose push result is "ok" (one row for both)
//   existsDifferent, different, differentFiles: from the newest row that has a push, when its result is exists-different and it is also the newest row of the course
//   alreadyThere: from the newest row that has a push; uploadOnly: from the newest row (an attempt that only retried the upload)
//   held: the newest row of the course is a held-for-review row (nothing was sent); state "held" wins over the receipt rules above
//   removalIncomplete: removal asked, not kept for review, the folder exists, and no finished row came after that push
// A receipt describes the archive copy: its facts are given for "uploaded" and "changed".

import type { LedgerRow } from "./ledger";
import { nonNeg, summaryIsEmpty } from "./ledgerArchive";
import { MISSING_REASON, REMOVED_REASON } from "./archiveText";
import type { HeldState } from "./archiveTypes";
import { isObj } from "./plan";
import { safeToken } from "./redact";
import type { ArchiveTotals, CourseArchive, CourseSummary, LocalState, PushResult } from "./types";

/** The only fields of a receipt file the Web reads. The manifest (its names can hold vendor ids) and the hashes are never read. */
export interface PushReceipt {
  attempt: number;
  pushedAt: string | null;
  storageClass: string | null;
  files: number | null;
  bytes: number | null;
  /** "drive" when the receipt says the copy is on the drive; absent otherwise. */
  where?: "drive";
}

export interface ArchiveFacts extends CourseArchive {
  summary: CourseSummary | null;
}

const FAILED: ReadonlySet<PushResult> = new Set<PushResult>(["upload-failed", "verify-failed", "refused", "marker-failed", "receipt-failed", "folder-changed", "exists-different"]);

/** The five allowed fields of a parsed receipt file; null for a wrong shape, a bad attempt, or a receipt that names another course. */
export function parseReceipt(value: unknown, key: string): PushReceipt | null {
  if (!isObj(value)) return null;
  const attempt = nonNeg(value.attempt);
  if (attempt === null || (value.courseKey !== undefined && value.courseKey !== key)) return null;
  const t = typeof value.pushedAt === "string" && value.pushedAt.length <= 40 ? Date.parse(value.pushedAt) : Number.NaN;
  return {
    attempt, pushedAt: Number.isFinite(t) ? new Date(t).toISOString() : null, storageClass: safeToken(value.storageClass),
    files: nonNeg(value.files), bytes: nonNeg(value.bytes), ...(value.where === "drive" ? { where: "drive" as const } : {}),
  };
}

/** The release rule of a held course. Twin of `review_hold` in `batch_us.py`: waiting until the owner's decisions file is modified later than
 *  the held row's `started` time; an unreadable `started` with a file counts as ready; no file is waiting.
 *  Known differences from the Python twin: the Web accepts only a plain file and reads milliseconds; Python follows links and reads finer time. */
export function heldReady(started: string | null, decisionsMtimeMs: number | null): boolean {
  if (decisionsMtimeMs === null) return false;
  const t = started === null ? Number.NaN : Date.parse(started);
  return Number.isFinite(t) ? decisionsMtimeMs > t : true;
}

/** A key -> its rows, in file order (one pass). */
export function rowsByKey(rows: LedgerRow[]): Map<string, LedgerRow[]> {
  const out = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    const own = out.get(r.key);
    if (own) own.push(r);
    else out.set(r.key, [r]);
  }
  return out;
}

const lastWhere = <T>(items: T[], test: (t: T) => boolean): number => {
  for (let i = items.length - 1; i >= 0; i--) if (test(items[i])) return i;
  return -1;
};

/** The saved summary of a course: the newest finished row's non-empty one, else the newest row's; null when none. */
export function newestSummary(rows: LedgerRow[]): CourseSummary | null {
  const has = (r: LedgerRow): boolean => r.summary !== undefined && !summaryIsEmpty(r.summary);
  const at = lastWhere(rows, (r) => r.status === "ok" && has(r));
  const any = at >= 0 ? at : lastWhere(rows, has);
  return any >= 0 ? (rows[any].summary ?? null) : null;
}

function uploadOf(rows: LedgerRow[], receipt: PushReceipt | null, newestOk: LedgerRow | undefined): CourseArchive["upload"] {
  const lastPush = rows.filter((r) => r.push !== undefined).pop(); // the newest row that HAS a push: a failure stays until a later push or a newer receipt
  if (lastPush?.push && FAILED.has(lastPush.push.result) && !(receipt !== null && receipt.attempt > lastPush.attempt)) return "failed";
  if (receipt !== null) {
    if (newestOk === undefined || receipt.attempt > newestOk.attempt) return "none";
    if (!rows.some((r) => r.attempt === receipt.attempt && r.push?.result === "ok")) return "none"; // a receipt needs the ok push of its own attempt
    return receipt.attempt === newestOk.attempt ? "uploaded" : "changed";
  }
  return lastPush?.push?.result === "dry-run" ? "trial" : "none";
}

/** The archive facts of ONE course. `rows` are its ledger rows, oldest to newest (the caller passes one key's rows only). */
export function deriveArchive(rows: LedgerRow[], receipt: PushReceipt | null, folderExists: boolean, decisionsMtimeMs: number | null = null): ArchiveFacts {
  const newestOkAt = lastWhere(rows, (r) => r.status === "ok");
  const newest = rows[rows.length - 1];
  const held: HeldState | null = newest?.push?.result === "held-for-review" && newest.push.why !== undefined
    ? { why: newest.push.why, ready: heldReady(newest.started, decisionsMtimeMs), ...(receipt !== null || rows.some((r) => r.push?.result === "ok") ? { earlierUpload: true as const } : {}) } : null;
  const upload = newest?.push?.result === "held-for-review" ? "held" : uploadOf(rows, receipt, rows[newestOkAt]);
  const local = folderExists ? "present" : upload === "uploaded" ? "removed" : newestOkAt >= 0 ? "missing" : "present";
  const okPushAt = lastWhere(rows, (r) => r.push?.result === "ok");
  const okPush = rows[okPushAt]?.push;
  const keptForReview = okPush?.keptForReview === true;
  const removalAsked = okPush?.removeLocal === true;
  const finishedAfter = newestOkAt > okPushAt;
  const facts = receipt !== null && (upload === "uploaded" || upload === "changed");
  const newestPush = rows.filter((r) => r.push !== undefined).pop()?.push; // the newest row that HAS a push
  const alreadyThere = newestPush?.alreadyThere;
  const where = newestPush !== undefined ? (newestPush.where ?? "archive") : (receipt?.where ?? "archive"); // a drive row or receipt means a move; no `where` means an upload
  return {
    where,
    ...(upload === "failed" && newestPush?.driveReason !== undefined ? { driveReason: newestPush.driveReason } : {}),
    ...(newestPush?.result === "folder-changed" ? { folderChanged: true as const } : {}),
    ...(newestPush?.result === "exists-different" && rows[rows.length - 1]?.push === newestPush // only while no later attempt row came after it
      ? { existsDifferent: true as const, ...(newestPush.different === undefined ? {} : { different: newestPush.different }), ...(newestPush.differentFiles === undefined ? {} : { differentFiles: newestPush.differentFiles }) }
      : {}),
    ...(held === null ? {} : { held }),
    ...(alreadyThere === undefined ? {} : { alreadyThere }), ...(rows[rows.length - 1]?.uploadOnly === true ? { uploadOnly: true as const } : {}),
    upload, local, keptForReview, removalAsked, removalIncomplete: removalAsked && !keptForReview && folderExists && !finishedAfter,
    files: facts ? receipt.files : null, bytes: facts ? receipt.bytes : null, storageClass: facts ? receipt.storageClass : null,
    pushedAt: facts ? receipt.pushedAt : null, summary: newestSummary(rows),
  };
}

export { MISSING_REASON, REMOVED_REASON };

/** Why "Run again" is not offered because the local folder is gone; null when it is there (or there is nothing to say). */
export const rerunBlockReason = (local: LocalState): string | null => (local === "removed" ? REMOVED_REASON : local === "missing" ? MISSING_REASON : null);

/** Run totals over the courses that have a push row or a receipt. `folderExists` is the real state of each course's folder. */
export function archiveTotals(items: { archive: ArchiveFacts; folderExists: boolean }[]): ArchiveTotals {
  const t: ArchiveTotals = { courses: items.length, uploaded: 0, removed: 0, bytesUploaded: 0, bytesOnMac: 0, failed: 0 };
  if (items.some((i) => i.archive.where === "drive")) t.where = "drive";
  for (const { archive: a, folderExists } of items) {
    if (a.upload === "uploaded" || a.upload === "changed") t.uploaded += 1; // the archive copy exists: same set as bytesUploaded
    if (a.upload === "failed") t.failed += 1;
    if (a.local === "removed") t.removed += 1;
    t.bytesUploaded += a.bytes ?? 0;
    if (folderExists) t.bytesOnMac += a.summary?.folderBytes ?? 0;
  }
  return t;
}
