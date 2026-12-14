// archiveServer.ts — SERVER-ONLY (fs): the receipt read and the per-course archive facts for the board and the course page. Read only.
// A receipt is a plain file (never a link) in a real `state/push` folder, at most 2 MB; only five of its fields are kept (see archive.ts)
// and only those are cached. Its manifest, hashes and the driver's error text never leave this module.

import fs from "node:fs";
import { isValidCourseKey } from "@/lib/localflow/config";
import { archiveTotals, deriveArchive, parseReceipt, rowsByKey, type ArchiveFacts, type PushReceipt } from "./archive";
import type { LedgerRow } from "./ledger";
import { lstatOrNull } from "./lstatOrNull";
import { overridePath } from "@/lib/localflow/review/paths";
import { courseDir, pushDir, receiptPath, runDir } from "./paths";
import type { ArchiveTotals } from "./types";

const RECEIPT_MAX_BYTES = 2_000_000;
const receiptCache = new Map<string, { size: number; mtimeMs: number; receipt: PushReceipt | null }>();

export const resetArchiveCache = (): void => receiptCache.clear();

/** Receipt file names of a run (keys only), from ONE readdir of a real `state/push` folder; empty when it is missing or a link. */
function receiptKeys(root: string, id: string): Set<string> {
  const dir = pushDir(root, id);
  if (lstatOrNull(dir)?.isDirectory() !== true) return new Set();
  try {
    return new Set(fs.readdirSync(dir).flatMap((n) => (n.endsWith(".json") && isValidCourseKey(n.slice(0, -5)) ? [n.slice(0, -5)] : [])));
  } catch {
    return new Set();
  }
}

/** One course's receipt: plain file, up to 2 MB, cached by size and write time. null when missing, linked, too big or unusable. */
function readReceipt(root: string, id: string, key: string): PushReceipt | null {
  const file = receiptPath(root, id, key);
  const st = lstatOrNull(file);
  if (!st || !st.isFile() || st.size > RECEIPT_MAX_BYTES) return null;
  const hit = receiptCache.get(file);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.receipt;
  let receipt: PushReceipt | null = null;
  try {
    receipt = parseReceipt(JSON.parse(fs.readFileSync(file, "utf8")), key);
  } catch {
    receipt = null;
  }
  receiptCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, receipt });
  return receipt;
}

/** Modification time (ms) of the owner's decisions file `<out-root>/overrides/<key>.json` (the review tool's own path), or null when it is not a plain file.
 *  Only asked for a course whose newest row is held for review; nothing else of the file is read. */
function decisionsMtime(root: string, id: string, key: string, rows: LedgerRow[]): number | null {
  if (rows[rows.length - 1]?.push?.result !== "held-for-review") return null;
  const st = lstatOrNull(overridePath(runDir(root, id), key));
  return st?.isFile() === true ? st.mtimeMs : null;
}

/** The archive facts of one course (its own ledger rows, oldest to newest): one lstat of its folder, one receipt read. */
export function archiveOf(root: string, id: string, key: string, rows: LedgerRow[]): ArchiveFacts & { folderExists: boolean } {
  const folderExists = lstatOrNull(courseDir(root, id, key)) !== null;
  const receipt = lstatOrNull(pushDir(root, id))?.isDirectory() === true ? readReceipt(root, id, key) : null;
  return { ...deriveArchive(rows, receipt, folderExists, decisionsMtime(root, id, key, rows)), folderExists };
}

/** Facts for every course that has a push row or a receipt, and the run totals. No walk of `runs/`. */
export function boardArchives(root: string, id: string, rows: LedgerRow[]): { byKey: Map<string, ArchiveFacts>; totals: ArchiveTotals } {
  const receipts = receiptKeys(root, id);
  const byKey = new Map<string, ArchiveFacts>();
  const items: { archive: ArchiveFacts; folderExists: boolean }[] = [];
  for (const [key, own] of rowsByKey(rows)) {
    if (!receipts.has(key) && !own.some((r) => r.push !== undefined)) continue;
    const folderExists = lstatOrNull(courseDir(root, id, key)) !== null;
    const archive = deriveArchive(own, receipts.has(key) ? readReceipt(root, id, key) : null, folderExists, decisionsMtime(root, id, key, own));
    byKey.set(key, archive);
    items.push({ archive, folderExists });
  }
  return { byKey, totals: archiveTotals(items) };
}
