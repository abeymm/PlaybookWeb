// queue.ts — queue ordering. Pure.

import { isDecidable } from "./parse";
import { emptyOverrides, openItems } from "./reducer";
import type { OverrideDoc, QueueRow, ReviewDoc, ReviewItem, Tier } from "./types";

const TIER_RANK: Record<Tier, number> = { MAJOR: 0, MINOR: 1 };

/** Items inside one course: MAJOR first, then hole, then id. */
export function sortItems(items: ReviewItem[]): ReviewItem[] {
  return [...items].sort((a, b) => TIER_RANK[a.tier] - TIER_RANK[b.tier] || a.hole - b.hole || a.id.localeCompare(b.id));
}

export interface QueueInput {
  key: string;
  review: ReviewDoc | null;
  overrides: OverrideDoc | null;
  error: string | null;
}

function rowFor(e: QueueInput): QueueRow {
  if (!e.review) {
    return { key: e.key, name: e.key, state: "", verdict: "", needsReview: false, approved: false, totalItems: 0, openItems: 0, decidedItems: 0, heldItems: 0, topTier: null, error: e.error ?? "unreadable review pack" };
  }
  const open = openItems(e.review, e.overrides ?? emptyOverrides(e.review.courseKey));
  const held = e.review.items.filter((i) => !isDecidable(i)).length;
  const topTier = open.reduce<Tier | null>((t, i) => (t === "MAJOR" || i.tier === "MAJOR" ? "MAJOR" : "MINOR"), null);
  return {
    key: e.key, name: e.review.courseName, state: e.review.state, verdict: e.review.verdict,
    needsReview: e.review.needsReview, approved: e.overrides?.courseApproved ?? false,
    totalItems: e.review.items.length, openItems: open.length, decidedItems: e.review.items.length - open.length - held, heldItems: held,
    topTier, error: null,
  };
}

/** An approved course whose pack still says needsReview: the pipeline has not released it yet. */
export const isApprovedHeld = (r: QueueRow): boolean => r.approved && r.needsReview;

/** 0 = needs review now, 1 = approved but still held, 2 = nothing flagged, 3 = approved and released, 4 = unreadable. */
function group(r: QueueRow): number {
  if (r.error) return 4;
  if (r.approved) return r.needsReview ? 1 : 3;
  return r.needsReview ? 0 : 2;
}

/** Courses that need review first (MAJOR before MINOR, then more open items first), then the rest. */
export function buildQueue(entries: QueueInput[]): QueueRow[] {
  const tier = (r: QueueRow): number => (r.topTier ? TIER_RANK[r.topTier] : 2);
  return entries
    .map(rowFor)
    .sort((a, b) => group(a) - group(b) || tier(a) - tier(b) || b.openItems - a.openItems || a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

/** Header counts: courses the owner MUST verify (needsReview, not yet approved) and optional ones (minor flags only). */
export function queueCounts(rows: QueueRow[]): { mustVerify: number; optional: number } {
  const live = rows.filter((r) => !r.error && (!r.approved || r.needsReview));
  return { mustVerify: live.filter((r) => r.needsReview).length, optional: live.filter((r) => !r.needsReview).length };
}

/** Default view = must-verify courses (plus approved and unreadable ones, for context); `showOptional` adds the rest. */
export function visibleRows(rows: QueueRow[], showOptional: boolean): QueueRow[] {
  return showOptional ? rows : rows.filter((r) => r.error || r.needsReview);
}
