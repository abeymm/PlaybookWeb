// reducer.ts — pure decision logic shared by the page and the server. Never mutates its input.

import { validateDecisionForItem } from "./parse";
import type { Decision, DecisionAction, OverrideDoc, ReviewDoc, ReviewItem } from "./types";

export function emptyOverrides(courseKey: string): OverrideDoc {
  return { schema: 1, courseKey, rev: 0, updatedAt: null, decisions: [], orphaned: [], courseApproved: false, approvedAt: null };
}

export function decisionFor(doc: OverrideDoc, itemId: string): Decision | undefined {
  return doc.decisions.find((d) => d.itemId === itemId);
}

/** An item is open until it has a decision other than `reject`. */
export function isItemOpen(doc: OverrideDoc, itemId: string): boolean {
  const d = decisionFor(doc, itemId);
  return !d || d.action === "reject";
}

export function openItems(review: ReviewDoc, doc: OverrideDoc): ReviewItem[] {
  return review.items.filter((i) => isItemOpen(doc, i.id));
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
    candidateId: action === "choose" ? (opts.candidateId ?? null) : null,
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
    if (isItemOpen(doc, sorted[idx].id)) return idx;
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
