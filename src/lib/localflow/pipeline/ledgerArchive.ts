// ledgerArchive.ts — pure: the two optional objects a batch driver writes on a ledger row, `summary` and `push`, as bounded typed values.
// HOSTILE data: every field is optional and checked on its own; a wrong type or a bad number becomes null (or an empty map).
// The push `error` text is never read: it may hold a bucket name or a path.

import { cleanupOfRelevance } from "./finalfile";
import { cleanNameTo, isObj } from "./plan";
import { LONG_DIGIT_RUN, safeToken } from "./redact";
import type { DriveReason, HeldWhy } from "./archiveTypes";
import type { CourseSummary, PushRecord, PushResult, SummarySources } from "./types";

export const PUSH_RESULTS: ReadonlySet<string> = new Set<PushResult>([
  "ok", "dry-run", "upload-failed", "verify-failed", "refused", "marker-failed", "receipt-failed", "skipped-no-verdict", "folder-changed", "exists-different", "held-for-review",
]);
const MAX_MAP = 100;
/** The name is kept longer than it is shown: the server hides vendor ids first and then cuts it to the display length (a cut must not leave a piece of an id). */
export const RAW_NAME_CHARS = 500;
/** A safe whole number of at least 0; else null. */
export const nonNeg = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);
const LABEL = /^[A-Za-z0-9][A-Za-z0-9 _.:+-]*$/;

/** A short plain label (letters, digits, space and _ . : + -), at most `max` characters, no run of 5 or more digits; else null. */
export function label(v: unknown, max: number): string | null {
  return typeof v === "string" && v.length <= max && LABEL.test(v) && !LONG_DIGIT_RUN.test(v) ? v : null;
}

const SENTENCE = /^[A-Za-z0-9][A-Za-z0-9 _.:+,()-]*$/;
const SOURCE_MAX = 160;

/** A plain source sentence (a label that may also hold , ( )), at most 160 characters, no run of 5 or more digits; else null. */
function sourceLabel(v: unknown): string | null {
  return typeof v === "string" && v.length <= SOURCE_MAX && SENTENCE.test(v) && !LONG_DIGIT_RUN.test(v) ? v : null;
}

/** A map of plain tokens to non-negative integers; keys or values that fail are skipped; at most 100 entries. */
function countMap(v: unknown): Record<string, number> {
  if (!isObj(v)) return {};
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v)) {
    const c = nonNeg(n);
    if (safeToken(k) === null || c === null) continue;
    out[k] = c;
    if (Object.keys(out).length >= MAX_MAP) break;
  }
  return out;
}

const year = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1900 && v <= 2200 ? v : null);
const holeCount = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 99 ? v : null);

function sourcesOf(v: unknown): SummarySources {
  const o = isObj(v) ? v : {};
  return { naipYear: year(o.naipYear), lidarYear: year(o.lidarYear), cutoutYear: year(o.cutoutYear), treeSource: sourceLabel(o.treeSource), demSource: sourceLabel(o.demSource) };
}

/** True when a summary carries nothing to show. */
export function summaryIsEmpty(s: CourseSummary): boolean {
  return s.name === null && s.holes === null && s.verdict === null && s.relevance === null && s.folderBytes === null
    && Object.keys(s.perTier).length === 0 && Object.keys(s.perCode).length === 0 && Object.keys(s.featureCounts).length === 0
    && Object.values(s.sources).every((x) => x === null);
}

/** The ledger row's `summary`, or null when it is not an object. */
export function parseSummary(v: unknown): CourseSummary | null {
  if (!isObj(v)) return null;
  const name = cleanNameTo(v.name, RAW_NAME_CHARS);
  return {
    name: typeof name === "string" ? name : null, holes: holeCount(v.holes), holeFiles: nonNeg(v.holeFiles), verdict: label(v.verdict, 40),
    guardSetVersion: label(typeof v.guardSetVersion === "number" ? String(v.guardSetVersion) : v.guardSetVersion, 40), perTier: countMap(v.perTier), perCode: countMap(v.perCode),
    needsReview: typeof v.needsReview === "boolean" ? v.needsReview : null, openItems: nonNeg(v.openItems), sources: sourcesOf(v.sources),
    relevance: cleanupOfRelevance(v.relevance), featureCounts: countMap(v.featureCounts), folderBytes: nonNeg(v.folderBytes), folderFiles: nonNeg(v.folderFiles),
  };
}

const MAX_DIFFERENT_FILES = 20;
const MAX_FILE_NAME = 300;
const CONTROL_CHAR = /[\u0000-\u001f\u007f]/;
const VENDOR_ID_RUN = /\d{10}/;

/** One archive file name relative to the course folder, or null: not a string, empty, over 300 characters, absolute, a `..` segment, a control character or a run of 10 or more digits. */
function archiveFileName(v: unknown, key: string | undefined): string | null {
  if (typeof v !== "string" || v === "" || v.length > MAX_FILE_NAME || v.startsWith("/")) return null;
  const withoutKey = key ? v.split(key).join("") : v; // the row's own course key may hold a long digit run; the name is kept as written
  if (CONTROL_CHAR.test(v) || VENDOR_ID_RUN.test(withoutKey) || v.split(/[\\/]/).includes("..")) return null;
  return v;
}

/** The first 20 acceptable names of an array; null when it is not an array. */
function differentFilesOf(v: unknown, key: string | undefined): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const x of v.slice(0, 1000)) {
    const name = archiveFileName(x, key);
    if (name !== null) out.push(name);
    if (out.length >= MAX_DIFFERENT_FILES) break;
  }
  return out;
}

/** The two exact reasons of a held-for-review push; anything else is dropped. */
const heldWhyOf = (v: unknown): HeldWhy | null => (v === "needs-review" || v === "no-review-result" ? v : null);

const DRIVE_REASONS: ReadonlySet<string> = new Set<DriveReason>(["not-attached", "same-disk", "read-only", "full"]);
/** The driver's exact drive reason, else null. */
export const driveReasonOf = (v: unknown): DriveReason | null => (typeof v === "string" && DRIVE_REASONS.has(v) ? (v as DriveReason) : null);

/** The ledger row's `push`, or null when it is not an object or its `result` is not a known value. */
export function parsePush(v: unknown, courseKey?: string): PushRecord | null {
  if (!isObj(v) || typeof v.result !== "string" || !PUSH_RESULTS.has(v.result)) return null;
  const alreadyThere = nonNeg(v.alreadyThere);
  const different = nonNeg(v.different);
  const differentFiles = differentFilesOf(v.differentFiles, courseKey);
  const why = heldWhyOf(v.why);
  const driveReason = driveReasonOf(v.driveReason);
  return {
    ...(v.where === "drive" ? { where: "drive" as const } : {}), ...(driveReason === null ? {} : { driveReason }),
    ...(why === null ? {} : { why }),
    ...(alreadyThere === null ? {} : { alreadyThere }),
    ...(different === null ? {} : { different }), ...(differentFiles === null ? {} : { differentFiles }),
    result: v.result as PushResult, files: nonNeg(v.files), bytes: nonNeg(v.bytes), storageClass: safeToken(v.storageClass),
    seconds: typeof v.seconds === "number" && Number.isFinite(v.seconds) && v.seconds >= 0 ? v.seconds : null,
    keptForReview: v.keptForReview === true, removeLocal: v.removeLocal === true,
  };
}
