import { describe, it, expect } from "vitest";
import { buildQueue, sortItems } from "../queue";
import { emptyOverrides } from "../reducer";
import { miniReview, K1, K2 } from "./helpers";
import type { Decision, ReviewDoc } from "../types";

const at = "2026-11-20T10:00:00.000Z";
const dec = (itemId: string, hole: number, action: Decision["action"] = "accept"): Decision => ({ itemId, hole, action, candidateId: null, geometry: null, note: "", at });

function course(key: string, name: string, tiers: Array<"MAJOR" | "MINOR">, needsReview = true): ReviewDoc {
  const r = miniReview();
  r.courseKey = key; r.courseName = name; r.needsReview = needsReview;
  r.items = tiers.map((t, i) => ({ id: `i${i}`, hole: i + 1, kind: "flag", codes: [], tier: t, vendorPoints: {}, defaultCandidate: null, candidates: [] }));
  return r;
}

describe("sortItems", () => {
  it("orders MAJOR first, then hole, then id", () => {
    expect(sortItems(miniReview().items).map((i) => i.id)).toEqual(["b", "c", "a"]);
  });
});

describe("buildQueue", () => {
  it("puts MAJOR courses first, then MINOR, then more open items first", () => {
    const rows = buildQueue([
      { key: "k-minor-2", review: course("k-minor-2", "Minor two", ["MINOR", "MINOR"]), overrides: null, error: null },
      { key: "k-major", review: course("k-major", "Major one", ["MAJOR"]), overrides: null, error: null },
      { key: "k-minor-1", review: course("k-minor-1", "Minor one", ["MINOR"]), overrides: null, error: null },
    ]);
    expect(rows.map((r) => r.key)).toEqual(["k-major", "k-minor-2", "k-minor-1"]);
    expect(rows[0]).toMatchObject({ topTier: "MAJOR", openItems: 1, totalItems: 1, decidedItems: 0, approved: false });
  });
  it("counts reject as open and anything else as decided; tier looks at open items only", () => {
    const review = course(K1, "A", ["MAJOR", "MINOR", "MINOR"]);
    const ov = emptyOverrides(K1);
    ov.decisions = [dec("i0", 1), dec("i1", 2, "reject")];
    const [row] = buildQueue([{ key: K1, review, overrides: ov, error: null }]);
    expect(row).toMatchObject({ openItems: 2, decidedItems: 1, topTier: "MINOR" });
  });
  it("sinks approved courses, courses with needsReview false, and unreadable packs", () => {
    const done = emptyOverrides(K2); done.decisions = [dec("i0", 1)]; done.courseApproved = true;
    const rows = buildQueue([
      { key: "bad", review: null, overrides: null, error: "boom" },
      { key: K2, review: course(K2, "Approved", ["MAJOR"], false), overrides: done, error: null },
      { key: "clean", review: course("clean", "Clean", ["MAJOR"], false), overrides: null, error: null },
      { key: K1, review: course(K1, "Open", ["MINOR"]), overrides: null, error: null },
    ]);
    expect(rows.map((r) => r.key)).toEqual([K1, "clean", K2, "bad"]);
    expect(rows[2].approved).toBe(true);
    expect(rows[3].error).toBe("boom");
  });
  it("breaks ties by name for a stable order", () => {
    const rows = buildQueue([
      { key: "b", review: course("b", "Beta", ["MINOR"]), overrides: null, error: null },
      { key: "a", review: course("a", "Alpha", ["MINOR"]), overrides: null, error: null },
    ]);
    expect(rows.map((r) => r.name)).toEqual(["Alpha", "Beta"]);
  });
});

describe("queue view (must verify vs optional)", () => {
  const row = (key: string, over: Partial<import("../types").QueueRow>): import("../types").QueueRow => ({
    key, name: key, state: "", verdict: "", needsReview: true, approved: false, totalItems: 1, openItems: 1, decidedItems: 0, heldItems: 0, topTier: "MAJOR", error: null, ...over,
  });
  const rows = [row("must", {}), row("held", { approved: true }), row("done", { approved: true, needsReview: false }), row("opt", { needsReview: false, topTier: "MINOR" }), row("bad", { error: "x" })];
  it("counts must-verify (an approved-but-held course stays in) and optional (released and unreadable ones are in neither)", async () => {
    const { queueCounts } = await import("../queue");
    expect(queueCounts(rows)).toEqual({ mustVerify: 2, optional: 1 });
  });
  it("default view hides optional rows; the toggle shows everything", async () => {
    const { visibleRows } = await import("../queue");
    expect(visibleRows(rows, false).map((r) => r.key)).toEqual(["must", "held", "bad"]);
    expect(visibleRows(rows, true).map((r) => r.key)).toEqual(["must", "held", "done", "opt", "bad"]);
  });
});

describe("approved but still held (C4)", () => {
  it("an approved course whose pack still says needsReview is listed before finished courses, flagged held, and counted as must-verify", async () => {
    const { queueCounts, visibleRows } = await import("../queue");
    const approvedHeld = emptyOverrides(K2); approvedHeld.decisions = [dec("i0", 1)]; approvedHeld.courseApproved = true;
    const approvedClean = emptyOverrides("fin"); approvedClean.decisions = [dec("i0", 1)]; approvedClean.courseApproved = true;
    const rows = buildQueue([
      { key: "fin", review: course("fin", "Finished", ["MAJOR"], false), overrides: approvedClean, error: null },
      { key: "clean", review: course("clean", "Clean", ["MAJOR"], false), overrides: null, error: null },
      { key: K2, review: course(K2, "Held", ["MAJOR"]), overrides: approvedHeld, error: null },
      { key: K1, review: course(K1, "Open", ["MINOR"]), overrides: null, error: null },
    ]);
    expect(rows.map((r) => r.key)).toEqual([K1, K2, "clean", "fin"]);
    expect(queueCounts(rows)).toEqual({ mustVerify: 2, optional: 1 });
    expect(visibleRows(rows, false).map((r) => r.key)).toEqual([K1, K2, "fin"].filter((k) => k !== "fin"));
  });
  it("an undecidable item is counted as held, not open", () => {
    const review = course(K1, "A", ["MAJOR", "MAJOR"]);
    review.items[1].decidable = false;
    const [row] = buildQueue([{ key: K1, review, overrides: null, error: null }]);
    expect(row).toMatchObject({ openItems: 1, heldItems: 1, decidedItems: 0, totalItems: 2 });
  });
});
