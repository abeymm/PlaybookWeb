import { describe, it, expect } from "vitest";
import { emptyOverrides, applyDecision, makeDecision, isItemOpen, openItems, nextOpenIndex, withApproval, decisionFor } from "../reducer";
import { sortItems } from "../queue";
import { miniReview, K1, poly } from "./helpers";
import type { Decision, OverrideDoc, ReviewDoc } from "../types";
import { isDecisionUsable } from "../parse";

const T0 = "2026-11-20T10:00:00.000Z";
const T1 = "2026-11-20T10:05:00.000Z";
const review = miniReview();
const item = (id: string) => review.items.find((i) => i.id === id)!;

describe("emptyOverrides", () => {
  it("starts at rev 0 with no orphans", () => {
    expect(emptyOverrides(K1)).toEqual({ schema: 1, courseKey: K1, rev: 0, updatedAt: null, decisions: [], orphaned: [], courseApproved: false, approvedAt: null });
  });
});

describe("makeDecision", () => {
  it("builds each action and checks it", () => {
    const c = makeDecision(item("a"), "choose", { candidateId: "osm" }, T0);
    expect(c).toEqual({ ok: true, decision: { itemId: "a", hole: 2, action: "choose", candidateId: "osm", geometry: null, note: "", at: T0 } });
    expect(makeDecision(item("a"), "choose", { candidateId: "ghost" }, T0).ok).toBe(false);
    expect(makeDecision(item("b"), "choose", { candidateId: "osm" }, T0).ok).toBe(false);
    const r = makeDecision(item("a"), "redraw", { geometry: poly() }, T0);
    expect(r.ok && r.decision.geometry).toEqual(poly());
    expect(makeDecision(item("a"), "redraw", { geometry: null }, T0).ok).toBe(false);
    expect(makeDecision(item("b"), "accept", {}, T0).ok).toBe(true);
    expect(makeDecision(item("b"), "reject", { note: "why" }, T0)).toMatchObject({ ok: true, decision: { note: "why" } });
  });
  it("carries imageYear only on a redraw made on an older image", () => {
    const older = makeDecision(item("a"), "redraw", { geometry: poly(), imageYear: 2021 }, T0);
    expect(older.ok && older.decision.imageYear).toBe(2021);
    const cur = makeDecision(item("a"), "redraw", { geometry: poly() }, T0);
    expect(cur.ok && "imageYear" in cur.decision).toBe(false);
    const acc = makeDecision(item("b"), "accept", { imageYear: 2021 }, T0);
    expect(acc.ok && "imageYear" in acc.decision).toBe(false);
    const ch = makeDecision(item("a"), "choose", { candidateId: "osm", imageYear: 2021 }, T0);
    expect(ch.ok && "imageYear" in ch.decision).toBe(false);
  });
});

describe("applyDecision", () => {
  const acc = (id: string) => { const m = makeDecision(item(id), "accept", {}, T0); if (!m.ok) throw new Error(m.error); return m.decision; };
  it("adds, and replaces the decision for the same item (one per item)", () => {
    let doc = emptyOverrides(K1);
    doc = applyDecision(doc, acc("b"), T0);
    const ch = makeDecision(item("a"), "choose", { candidateId: "model" }, T1);
    if (!ch.ok) throw new Error();
    doc = applyDecision(doc, ch.decision, T1);
    expect(doc.decisions.map((d) => d.itemId)).toEqual(["b", "a"]);
    const rej = makeDecision(item("b"), "reject", {}, T1);
    if (!rej.ok) throw new Error();
    doc = applyDecision(doc, rej.decision, T1);
    expect(doc.decisions).toHaveLength(2);
    expect(decisionFor(doc, "b")?.action).toBe("reject");
    expect(doc.updatedAt).toBe(T1);
  });
  it("does not mutate its input and clears approval", () => {
    const before = { ...emptyOverrides(K1), courseApproved: true, approvedAt: T0 };
    const copy = JSON.stringify(before);
    const after = applyDecision(before, acc("b"), T1);
    expect(JSON.stringify(before)).toBe(copy);
    expect(after.courseApproved).toBe(false);
    expect(after.approvedAt).toBeNull();
  });
});

describe("open items", () => {
  it("an item is open until it has a non-reject decision", () => {
    let doc = emptyOverrides(K1);
    expect(openItems(review, doc).map((i) => i.id).sort()).toEqual(["a", "b", "c"]);
    const m = makeDecision(item("b"), "reject", {}, T0); if (!m.ok) throw new Error();
    doc = applyDecision(doc, m.decision, T0);
    expect(isItemOpen(doc, item("b"))).toBe(true);
    const m2 = makeDecision(item("b"), "accept", {}, T0); if (!m2.ok) throw new Error();
    doc = applyDecision(doc, m2.decision, T0);
    expect(isItemOpen(doc, item("b"))).toBe(false);
    expect(openItems(review, doc)).toHaveLength(2);
  });
});

describe("nextOpenIndex", () => {
  const sorted = sortItems(review.items); // b, c, a
  it("moves to the next open item, wraps, and stays when nothing else is open", () => {
    let doc = emptyOverrides(K1);
    expect(nextOpenIndex(sorted, doc, 0)).toBe(1);
    expect(nextOpenIndex(sorted, doc, 2)).toBe(0);
    for (const id of ["c", "a"]) { const m = makeDecision(item(id), "accept", {}, T0); if (!m.ok) throw new Error(); doc = applyDecision(doc, m.decision, T0); }
    expect(nextOpenIndex(sorted, doc, 1)).toBe(0); // only b left
    expect(nextOpenIndex(sorted, doc, 0)).toBeNull(); // b is current, nothing else open
    const m = makeDecision(item("b"), "accept", {}, T0); if (!m.ok) throw new Error();
    doc = applyDecision(doc, m.decision, T0);
    expect(nextOpenIndex(sorted, doc, 0)).toBeNull();
  });
});

describe("withApproval", () => {
  it("refuses while items are open, stamps approvedAt once, and can unapprove", () => {
    const doc = emptyOverrides(K1);
    expect(withApproval(review, doc, true, T0).ok).toBe(false);
    let full = doc;
    for (const id of ["a", "b", "c"]) { const m = makeDecision(item(id), "accept", {}, T0); if (!m.ok) throw new Error(); full = applyDecision(full, m.decision, T0); }
    const ok = withApproval(review, full, true, T1);
    expect(ok.ok && ok.doc).toMatchObject({ courseApproved: true, approvedAt: T1 });
    const un = withApproval(review, (ok as { doc: OverrideDoc }).doc, false, T1);
    expect(un.ok && un.doc).toMatchObject({ courseApproved: false, approvedAt: null });
  });
});

describe("accept on a green item carries the default candidate (C1)", () => {
  it("fills candidateId from item.defaultCandidate; a flag accept carries none", () => {
    expect(makeDecision(item("a"), "accept", {}, T0)).toMatchObject({ ok: true, decision: { action: "accept", candidateId: "model" } });
    expect(makeDecision(item("b"), "accept", {}, T0)).toMatchObject({ ok: true, decision: { candidateId: null } });
  });
  it("refuses when a green item has no default candidate", () => {
    const noDefault = { ...item("a"), defaultCandidate: null };
    expect(makeDecision(noDefault, "accept", {}, T0).ok).toBe(false);
  });
});

describe("redraw only on green (C2) and nothing on an undecidable item (C3)", () => {
  it("a flag item refuses redraw", () => {
    expect(makeDecision(item("b"), "redraw", { geometry: poly() }, T0).ok).toBe(false);
  });
  it("an undecidable item refuses every action", () => {
    const held = { ...item("a"), decidable: false };
    for (const action of ["accept", "reject", "choose", "redraw"] as const) {
      expect(makeDecision(held, action, { candidateId: "model", geometry: poly() }, T0), action).toMatchObject({ ok: false });
    }
  });
});

describe("open items with the new rules (C3, C5)", () => {
  const dec = (itemId: string, hole: number, extra: Partial<Decision> = {}): Decision => ({ itemId, hole, action: "accept", candidateId: null, geometry: null, note: "", at: T0, ...extra });
  const withDecisions = (decisions: Decision[]): OverrideDoc => ({ ...emptyOverrides(K1), decisions });
  const rv = (): ReviewDoc => ({ ...miniReview(), items: miniReview().items.map((i) => (i.id === "c" ? { ...i, decidable: false } : i)) });

  it("an undecidable item is not open and does not block approval", () => {
    const r = rv();
    const doc = withDecisions([dec("a", 2, { candidateId: "model" }), dec("b", 1)]);
    expect(openItems(r, emptyOverrides(K1)).map((i) => i.id).sort()).toEqual(["a", "b"]);
    expect(withApproval(r, doc, true, T1).ok).toBe(true);
  });
  it("stale stored decisions leave the item open: old green accept, redraw on a flag", () => {
    expect(isItemOpen(withDecisions([dec("a", 2)]), item("a"))).toBe(true);
    expect(isItemOpen(withDecisions([dec("a", 2, { candidateId: "osm" })]), item("a"))).toBe(true); // not the default
    expect(isItemOpen(withDecisions([dec("a", 2, { candidateId: "model" })]), item("a"))).toBe(false);
    expect(isItemOpen(withDecisions([dec("b", 1, { action: "redraw", geometry: poly() })]), item("b"))).toBe(true);
    expect(isDecisionUsable(dec("b", 1, { action: "redraw", geometry: poly() }), item("b"))).toBe(false);
  });
  it("a stored decision on an undecidable item makes it neither open nor decided-usable", () => {
    const held = rv().items.find((i) => i.id === "c")!;
    expect(isItemOpen(withDecisions([dec("c", 1, { candidateId: "model" })]), held)).toBe(false);
    expect(isDecisionUsable(dec("c", 1, { candidateId: "model" }), held)).toBe(false);
  });
});
