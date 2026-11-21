// reducer.ts — pure decision logic shared by the page and the server. Never mutates its input.

import { blockingItems, isDecidable, isDecisionUsable, validateDecisionForItem } from "./parse";
import type { Decision, DecisionAction, OverrideDoc, ReviewDoc, ReviewItem } from "./types";

export function emptyOverrides(courseKey: string): OverrideDoc {
  return { schema: 1, courseKey, rev: 0, updatedAt: null, decisions: [], orphaned: [], courseApproved: false, approvedAt: null };
}

export function decisionFor(doc: OverrideDoc, itemId: string): Decision | undefined {
  return doc.decisions.find((d) => d.itemId === itemId);
}

/**
 * An item is open (blocks approval) until the pipeline can use its decision. An item nobody can decide
 * (`decidable: false`) is never open. A stored decision the pipeline cannot use leaves the item open again.
 */
export function isItemOpen(doc: OverrideDoc, item: ReviewItem): boolean {
  if (!isDecidable(item)) return false;
  const d = decisionFor(doc, item.id);
  return !d || !isDecisionUsable(d, item);
}

export function openItems(review: ReviewDoc, doc: OverrideDoc): ReviewItem[] {
  return blockingItems(review, doc.decisions);
}

export interface DecisionOpts {
  candidateId?: string | null;
  geometry?: GeoJSON.Polygon | null;
  /** Aerial year in view when it is not the current image; kept on a redraw only. */
  imageYear?: number;
  note?: string;
}

export function makeDecision(
  item: ReviewItem, action: DecisionAction, opts: DecisionOpts, now: string,
): { ok: true; decision: Decision } | { ok: false; error: string } {
  const decision: Decision = {
    itemId: item.id, hole: item.hole, action,
    candidateId: action === "choose" ? (opts.candidateId ?? null) : action === "accept" && item.kind === "green" ? item.defaultCandidate : null,
    geometry: action === "redraw" ? (opts.geometry ?? null) : null,
    ...(action === "redraw" && opts.imageYear !== undefined ? { imageYear: opts.imageYear } : {}),
    note: opts.note ?? "", at: now,
  };
  const error = validateDecisionForItem(decision, item);
  return error ? { ok: false, error } : { ok: true, decision };
}

/** One decision per item: a new one replaces the old. Any change clears course approval. */
export function applyDecision(doc: OverrideDoc, decision: Decision, now: string): OverrideDoc {
  const exists = doc.decisions.some((d) => d.itemId === decision.itemId);
  const decisions = exists ? doc.decisions.map((d) => (d.itemId === decision.itemId ? decision : d)) : [...doc.decisions, decision];
  return { ...doc, decisions, updatedAt: now, courseApproved: false, approvedAt: null };
}

/** Index of the next open item after `from` (wrapping), never `from` itself; null when none. */
export function nextOpenIndex(sorted: ReviewItem[], doc: OverrideDoc, from: number): number | null {
  const n = sorted.length;
  for (let k = 1; k < n; k++) {
    const idx = (from + k) % n;
    if (isItemOpen(doc, sorted[idx])) return idx;
  }
  return null;
}

export function withApproval(
  review: ReviewDoc, doc: OverrideDoc, approved: boolean, now: string,
): { ok: true; doc: OverrideDoc } | { ok: false; error: string } {
  if (approved) {
    const open = openItems(review, doc).length;
    if (open > 0) return { ok: false, error: `${open} item(s) still open` };
    return { ok: true, doc: { ...doc, courseApproved: true, approvedAt: doc.approvedAt ?? now, updatedAt: now } };
  }
  return { ok: true, doc: { ...doc, courseApproved: false, approvedAt: null, updatedAt: now } };
}
