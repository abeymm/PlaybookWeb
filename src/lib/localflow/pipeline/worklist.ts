// worklist.ts — pure: the work list CSV (header golfapi_id,key,class,shard,state,region) -> key -> {state, vendorId, class}.
// Header driven and tolerant of missing columns. `vendorId` is SERVER-ONLY: it only hides ids in log text.

import { parseReviewCsv } from "@/lib/localflow/book";

export interface WorklistEntry {
  state: string | null;
  vendorId: string | null;
  /** The `class` column (for example RUN), as written. */
  class: string | null;
}

/** Parse the work list. Without a `key` column the map is empty. */
export function parseWorklist(csvText: string): Map<string, WorklistEntry> {
  const out = new Map<string, WorklistEntry>();
  const table = parseReviewCsv(csvText);
  if (!table.columns.includes("key")) return out;
  for (const r of table.rows) {
    const key = (r.key ?? "").trim();
    if (key === "") continue;
    const state = (r.state ?? "").trim();
    const vendorId = (r.golfapi_id ?? "").trim();
    const cls = (r.class ?? "").trim();
    out.set(key, { state: state === "" ? null : state, vendorId: vendorId === "" ? null : vendorId, class: cls === "" ? null : cls });
  }
  return out;
}
