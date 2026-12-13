// summaryNames.ts — SERVER-ONLY: the display names saved in ledger summaries, with vendor ids hidden FIRST and the cut to the display length AFTER.
// Hiding ids over every name is slow on a big run, so the result is cached per run on the ledger file's size and write time (and the known ids).

import { newestSummary, rowsByKey } from "./archive";
import type { LedgerRow } from "./ledger";
import { cleanName } from "./plan";

type Hide = (t: string | null) => string | null;

/** How many times names were really computed (tests read it to prove a repeat read is served from the cache). */
export const summaryNameStats = { computed: 0 };
const cache = new Map<string, { stamp: string; names: Map<string, string> }>();

export const resetSummaryNames = (): void => cache.clear();

/** A saved name for display: vendor ids hidden FIRST, then cleaned and cut to the display length (the same order as the names file). */
export function shownName(raw: string | null, hide: Hide): string | null {
  const cut = raw === null ? null : cleanName(hide(raw));
  return typeof cut === "string" ? cut : null;
}

/** key -> the saved summary's course name, for every course whose newest saved summary has one and whose own id is known (`ownKnown`).
 *  `stamp` (null = do not cache) identifies what the answer depends on: the ledger file's size and write time and the known ids. */
export function summaryNamesFor(cacheKey: string, stamp: string | null, rows: LedgerRow[], hide: Hide, ownKnown: (key: string) => boolean): Map<string, string> {
  const hit = cache.get(cacheKey);
  if (stamp !== null && hit?.stamp === stamp) return hit.names;
  summaryNameStats.computed += 1;
  const names = new Map<string, string>();
  for (const [key, own] of rowsByKey(rows)) {
    const name = ownKnown(key) ? shownName(newestSummary(own)?.name ?? null, hide) : null;
    if (name) names.set(key, name);
  }
  if (stamp !== null) cache.set(cacheKey, { stamp, names });
  return names;
}
