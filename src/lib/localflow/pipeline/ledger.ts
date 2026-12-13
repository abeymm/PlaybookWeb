// ledger.ts — pure parser for state/ledger.jsonl (append only; the last line may be half written).
// A row carries no vendor id. The ids come back separately in `vendorIds`, which is SERVER-ONLY.

import { isValidCourseKey } from "@/lib/localflow/config";
import { parsePush, parseSummary } from "./ledgerArchive";
import { safeToken } from "./redact";
import type { CourseSummary, PushRecord } from "./types";

export interface LedgerRow {
  key: string;
  /** 0 for a skip row. */
  attempt: number;
  started: string | null;
  ended: string | null;
  seconds: number | null;
  /** As written ("ok", "failed", "skipped", or anything else). */
  status: string;
  failureClass: string | null;
  /** A "run again" row: the step it started from (a plain token). Absent for any other row. */
  rerunFrom?: string;
  /** The facts the driver saved with this attempt (absent when it saved none). */
  summary?: CourseSummary;
  /** The upload record of this attempt (absent when none, or when its result is unknown). */
  push?: PushRecord;
  /** True when the driver only retried the upload of this attempt (no steps ran). Absent otherwise. */
  uploadOnly?: true;
}

export interface ParsedLedger {
  rows: LedgerRow[];
  /** key -> vendor id. Never put this in a response. */
  vendorIds: Map<string, string>;
}

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function parseLine(line: string): { row: LedgerRow; vendorId: string | null } | null {
  let v: unknown;
  try {
    v = JSON.parse(line);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const key = str(o.key);
  const status = str(o.status);
  if (key === null || status === null || !isValidCourseKey(key)) return null;
  const attempt = num(o.attempt);
  const row: LedgerRow = {
    key, status,
    attempt: attempt !== null && Number.isInteger(attempt) && attempt >= 0 ? attempt : 0,
    started: str(o.started), ended: str(o.ended), seconds: num(o.seconds), failureClass: str(o.failureClass),
  };
  const rerunFrom = safeToken(o.rerunFrom);
  if (rerunFrom !== null) row.rerunFrom = rerunFrom;
  const summary = parseSummary(o.summary);
  if (summary !== null) row.summary = summary;
  const push = parsePush(o.push, key);
  if (push !== null) row.push = push;
  if (o.uploadOnly === true) row.uploadOnly = true;
  return { row, vendorId: str(o.golfapiId) };
}

/** Parse the ledger text. Blank and broken lines (including a half-written last line) are skipped. */
export function parseLedger(text: string): ParsedLedger {
  const rows: LedgerRow[] = [];
  const vendorIds = new Map<string, string>();
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const parsed = parseLine(line);
    if (!parsed) continue;
    rows.push(parsed.row);
    if (parsed.vendorId) vendorIds.set(parsed.row.key, parsed.vendorId);
  }
  return { rows, vendorIds };
}
