import { describe, it, expect } from "vitest";
import { parseReview, parseOverrides, isValidPolygon, validateDecision } from "../parse";
import { fixtureReview, K1, K2, miniReview, poly } from "./helpers";
import type { Decision, ReviewDoc } from "../types";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

describe("isValidPolygon", () => {
  it("accepts a closed ring and rejects the rest", () => {
    expect(isValidPolygon(poly())).toBe(true);
    expect(isValidPolygon({ type: "Polygon", coordinates: [] })).toBe(false);
    expect(isValidPolygon({ type: "Point", coordinates: [0, 0] })).toBe(false);
    expect(isValidPolygon({})).toBe(false);
    expect(isValidPolygon(null)).toBe(false);
    const open = poly(); open.coordinates[0].pop();
    expect(isValidPolygon(open)).toBe(false);
    const tri = { type: "Polygon", coordinates: [[[0, 0], [1, 0], [0, 0]]] };
    expect(isValidPolygon(tri)).toBe(false);
    const nan = poly(); nan.coordinates[0][1] = [NaN, 1];
    expect(isValidPolygon(nan)).toBe(false);
    const far = poly(); far.coordinates[0][1] = [200, 1]; far.coordinates[0][4] = far.coordinates[0][0];
    expect(isValidPolygon(far)).toBe(false);
    expect(isValidPolygon({ type: "Polygon", coordinates: [[[0, 0], [0, 0], [0, 0], [0, 0]]] })).toBe(false);
  });
});

describe("parseReview", () => {
  it("parses the fixture packs", () => {
    const r = parseReview(fixtureReview(K1), K1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.items.map((i) => i.id)).toEqual(["h07-green", "h12-green", "h03-flag-TEE_OFF_HOLE"]);
    expect(r.value.layers.aerial?.year).toBe(2023);
    expect(r.value.layers.osm).toEqual({ file: "osm.geojson" });
    const r2 = parseReview(fixtureReview(K2), K2);
    expect(r2.ok && r2.value.layers.hillshade).toBe(null);
  });
  it("rejects a wrong schema, wrong key, bad tier/verdict, duplicate ids", () => {
    const base = fixtureReview(K1) as Record<string, unknown>;
    const mut = (f: (d: Json) => void) => { const d = clone(base); f(d); return d; };
    expect(parseReview(mut((d) => (d.schema = 2)), K1).ok).toBe(false);
    expect(parseReview(base, K2).ok).toBe(false);
    expect(parseReview(mut((d) => (d.verdict = "MAYBE")), K1).ok).toBe(false);
    expect(parseReview(mut((d) => (d.items[0].tier = "HUGE")), K1).ok).toBe(false);
    expect(parseReview(mut((d) => d.items.push(clone(d.items[0]))), K1).ok).toBe(false);
    expect(parseReview(mut((d) => (d.items[0].hole = 0)), K1).ok).toBe(false);
    expect(parseReview(null, K1).ok).toBe(false);
    expect(parseReview("x", K1).ok).toBe(false);
  });
  it("rejects bad layer corners and unsafe layer file names", () => {
    const base = fixtureReview(K1);
    const a = clone(base) as Json; a.layers.aerial.corners = [[0, 0]];
    expect(parseReview(a, K1).ok).toBe(false);
    for (const f of ["../x.jpg", "a/b.jpg", ".hidden", "", "a\\b.png"]) {
      const b = clone(base) as Json; b.layers.aerial.file = f;
      expect(parseReview(b, K1).ok, f).toBe(false);
    }
  });
  it("drops a candidate with bad geometry with a warning, keeps the item", () => {
    const d = clone(fixtureReview(K1)) as Json;
    d.items[0].candidates[1].geometry = {};
    const r = parseReview(d, K1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.items[0].candidates.map((c) => c.id)).toEqual(["model", "estimated"]);
    expect(r.warnings.join(" ")).toContain("osm");
  });
  it("nulls a defaultCandidate that names no candidate", () => {
    const d = clone(fixtureReview(K1)) as Json;
    d.items[0].defaultCandidate = "nope";
    const r = parseReview(d, K1);
    expect(r.ok && r.value.items[0].defaultCandidate).toBe(null);
  });
});

describe("layers.aerialAlt", () => {
  const withAlt = (alt: unknown) => { const d = clone(fixtureReview(K1)) as Json; if (alt === undefined) delete d.layers.aerialAlt; else d.layers.aerialAlt = alt; return d; };
  const corners = () => (clone(fixtureReview(K1)) as Json).layers.aerial.corners;
  const entry = (year: number, over: Record<string, unknown> = {}) => ({ file: `aerial_${year}.jpg`, corners: corners(), year, ...over });
  it("is optional: absent, null and empty all give []", () => {
    for (const v of [undefined, null, []]) {
      const r = parseReview(withAlt(v), K1);
      expect(r.ok && r.value.layers.aerialAlt).toEqual([]);
    }
  });
  it("reads the fixture's 2021 image", () => {
    const r = parseReview(fixtureReview(K1), K1);
    expect(r.ok && r.value.layers.aerialAlt.map((a) => [a.year, a.file])).toEqual([[2021, "aerial_2021.jpg"]]);
  });
  it("keeps up to 4, newest first; the 5th is dropped with a warning", () => {
    const r = parseReview(withAlt([entry(2015), entry(2021), entry(2019), entry(2017), entry(2013)]), K1);
    expect(r.ok && r.value.layers.aerialAlt.map((a) => a.year)).toEqual([2021, 2019, 2017, 2015]);
    expect(r.ok && r.warnings.join(" ")).toContain("2013");
  });
  it("drops a bad file name, duplicate year, the current year, or bad corners; the pack still loads", () => {
    const alt = [entry(2021, { file: "../aerial_2021.jpg" }), entry(2019, { file: "other.jpg" }), entry(2017, { corners: [[0, 0]] }), entry(2015), entry(2015), entry(2023), entry(2011, { year: "x" })];
    const r = parseReview(withAlt(alt), K1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.layers.aerialAlt.map((a) => a.year)).toEqual([2015]);
    expect(r.warnings.length).toBe(6);
    expect(r.value.items).toHaveLength(3);
  });
  it("a non-array aerialAlt is a warning, not a failure", () => {
    const r = parseReview(withAlt("nope"), K1);
    expect(r.ok && r.value.layers.aerialAlt).toEqual([]);
    expect(r.ok && r.warnings.length).toBe(1);
  });
});

describe("validateDecision", () => {
  const review = miniReview();
  const at = "2026-11-20T10:00:00.000Z";
  const d = (over: Partial<Decision>): Decision => ({ itemId: "a", hole: 2, action: "choose", candidateId: "osm", geometry: null, note: "", at, ...over });
  it("accepts the four valid shapes", () => {
    expect(validateDecision(d({}), review)).toBeNull();
    expect(validateDecision(d({ action: "redraw", candidateId: null, geometry: poly() }), review)).toBeNull();
    expect(validateDecision(d({ action: "accept", candidateId: "model" }), review)).toBeNull();
    expect(validateDecision(d({ action: "reject", candidateId: null }), review)).toBeNull();
  });
  it("rejects everything else", () => {
    expect(validateDecision(d({ itemId: "zzz" }), review)).toMatch(/unknown item/);
    expect(validateDecision(d({ hole: 9 }), review)).toMatch(/hole/);
    expect(validateDecision(d({ candidateId: null }), review)).toMatch(/candidateId/);
    expect(validateDecision(d({ candidateId: "ghost" }), review)).toMatch(/candidate/);
    expect(validateDecision(d({ action: "redraw", candidateId: null, geometry: null }), review)).toMatch(/Polygon/);
    expect(validateDecision(d({ action: "redraw", candidateId: null, geometry: { type: "Polygon", coordinates: [] } }), review)).toMatch(/Polygon/);
    expect(validateDecision(d({ itemId: "b", hole: 1, action: "accept", candidateId: "osm" }), review)).toMatch(/candidateId/);
    expect(validateDecision(d({ action: "accept", candidateId: "model", geometry: poly() }), review)).toMatch(/geometry/);
    expect(validateDecision(d({ action: "fly" as never }), review)).toMatch(/action/);
    expect(validateDecision(d({ at: "yesterday" }), review)).toMatch(/at/);
    expect(validateDecision(d({ note: "x".repeat(2001) }), review)).toMatch(/note/);
    expect(validateDecision("nope" as never, review)).toMatch(/object/);
  });
  it("imageYear: only on redraw, only a year listed in layers.aerialAlt", () => {
    const rv = miniReview();
    rv.layers.aerialAlt = [{ file: "aerial_2021.jpg", corners: [[0, 0], [1, 0], [1, 1], [0, 1]], year: 2021 }] as never;
    const redraw = (over: Record<string, unknown>) => d({ action: "redraw", candidateId: null, geometry: poly(), ...over } as Partial<Decision>);
    expect(validateDecision(redraw({ imageYear: 2021 }), rv)).toBeNull();
    expect(validateDecision(redraw({}), rv)).toBeNull();
    for (const bad of [2020, 2021.5, "2021", null, NaN]) expect(validateDecision(redraw({ imageYear: bad }), rv), String(bad)).toMatch(/imageYear/);
    expect(validateDecision(redraw({ imageYear: 2021 }), review)).toMatch(/imageYear/);
    expect(validateDecision(d({ imageYear: 2021 } as Partial<Decision>), rv)).toMatch(/imageYear/);
    expect(validateDecision(d({ action: "accept", candidateId: null, imageYear: 2021 } as Partial<Decision>), rv)).toMatch(/imageYear/);
  });
});

describe("redraw polygon rules", () => {
  const review = miniReview();
  const at = "2026-11-20T10:00:00.000Z";
  const redraw = (geometry: unknown) => ({ itemId: "a", hole: 2, action: "redraw", candidateId: null, geometry, note: "", at });
  it("rejects interior rings, zero-area rings, spikes and over-long rings", () => {
    const outer = [[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]];
    const hole = [[1, 1], [2, 1], [2, 2], [1, 2], [1, 1]];
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [outer, hole] }), review)).toMatch(/interior/);
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [[[0, 0], [1, 1], [2, 2], [0, 0]]] }), review)).toMatch(/Polygon/);
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [[[0, 0], [2, 0], [1, 0], [3, 0], [0, 0]]] }), review)).toMatch(/Polygon/);
    const spike = [[0, 0], [4, 0], [4, 4], [4, 6], [4, 4], [0, 4], [0, 0]];
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [spike] }), review)).toMatch(/Polygon/);
    const many = Array.from({ length: 501 }, (_, i) => [Math.cos(i / 80), Math.sin(i / 80)]);
    many.push(many[0]);
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [many] }), review)).toMatch(/vertices/);
    expect(validateDecision(redraw({ type: "Polygon", coordinates: [outer] }), review)).toBeNull();
    void at;
  });
});

describe("parseOverrides", () => {
  const review = miniReview();
  const at = "2026-11-20T10:00:00.000Z";
  const doc = (decisions: unknown[], extra: Record<string, unknown> = {}) => ({ schema: 1, rev: 3, orphaned: [], courseKey: K1, updatedAt: at, decisions, courseApproved: false, approvedAt: null, ...extra });
  const dec = (itemId: string, hole: number, extra: Record<string, unknown> = {}) => ({ itemId, hole, action: "accept", candidateId: null, geometry: null, note: "", at, ...extra });

  it("strict: parses a good file", () => {
    const r = parseOverrides(doc([dec("b", 1)]), review, "strict");
    expect(r.ok && r.value.decisions).toHaveLength(1);
  });
  it("strict: rejects wrong key, duplicate item, approved with open items, bad flags", () => {
    expect(parseOverrides(doc([], { courseKey: K2 }), review, "strict").ok).toBe(false);
    expect(parseOverrides(doc([dec("b", 1), dec("b", 1)]), review, "strict").ok).toBe(false);
    expect(parseOverrides(doc([dec("b", 1)], { courseApproved: true, approvedAt: at }), review, "strict").ok).toBe(false);
    expect(parseOverrides(doc([], { courseApproved: "yes" }), review, "strict").ok).toBe(false);
    expect(parseOverrides(doc([dec("zzz", 1)]), review, "strict").ok).toBe(false);
    expect(parseOverrides({ ...doc([]), schema: 2 }, review, "strict").ok).toBe(false);
    expect(parseOverrides(null, review, "strict").ok).toBe(false);
  });
  it("strict: approved is fine once every item has a non-reject decision", () => {
    const all = [dec("a", 2, { candidateId: "model" }), dec("b", 1), dec("c", 1, { candidateId: "model" })];
    expect(parseOverrides(doc(all, { courseApproved: true, approvedAt: at }), review, "strict").ok).toBe(true);
    const rej = [dec("a", 2, { action: "reject" }), dec("b", 1), dec("c", 1, { candidateId: "model" })];
    expect(parseOverrides(doc(rej, { courseApproved: true, approvedAt: at }), review, "strict").ok).toBe(false);
  });
  it("lenient: drops stale decisions and clears approval, with warnings", () => {
    const r = parseOverrides(doc([dec("gone", 1), dec("b", 1)], { courseApproved: true, approvedAt: at }), review, "lenient");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.decisions.map((x) => x.itemId)).toEqual(["b"]);
    expect(r.value.orphaned).toHaveLength(1);
    expect(r.value.orphaned[0]).toMatchObject({ itemId: "gone", reason: expect.stringContaining("unknown item") });
    expect(r.value.courseApproved).toBe(false);
    expect(r.warnings.length).toBeGreaterThan(0);
  });
  it("reads rev (defaults to 0) and keeps existing orphaned entries", () => {
    const r = parseOverrides(doc([], { orphaned: [{ itemId: "old", reason: "x" }] }), review, "lenient");
    expect(r.ok && r.value.rev).toBe(3);
    expect(r.ok && r.value.orphaned).toEqual([{ itemId: "old", reason: "x" }]);
    const { rev: _rev, ...noRev } = doc([]) as Record<string, unknown>; void _rev;
    expect(parseOverrides(noRev, review, "lenient")).toMatchObject({ ok: true, value: { rev: 0, orphaned: [] } });
    expect(parseOverrides(doc([], { rev: -1 }), review, "lenient").ok).toBe(false);
    expect(parseOverrides(doc([], { orphaned: "x" }), review, "lenient").ok).toBe(false);
  });
  it("lenient still fails on a file that is not an override doc", () => {
    expect(parseOverrides("x", review, "lenient").ok).toBe(false);
    expect(parseOverrides(doc([], { courseKey: K2 }), review, "lenient").ok).toBe(false);
  });
});

describe("decidable flag (C3)", () => {
  it("parses decidable:false; absent or any other value means decidable", () => {
    const raw = clone(fixtureReview()) as Json;
    raw.items[0].decidable = false;
    raw.items[1].decidable = "no";
    const r = parseReview(raw, K1);
    expect(r.ok && r.value.items.map((i) => i.decidable)).toEqual([false, undefined, undefined]);
  });
});

describe("new-write rules (C1, C2, C3) and tolerated stored data (C5)", () => {
  const at = "2026-11-20T10:00:00.000Z";
  const base = { geometry: null, note: "", at };
  const rv = (): ReviewDoc => ({ ...miniReview(), items: miniReview().items.map((i) => (i.id === "c" ? { ...i, decidable: false } : i)) });
  const oldAccept = { itemId: "a", hole: 2, action: "accept", candidateId: null, ...base };
  const redrawFlag = { itemId: "b", hole: 1, action: "redraw", candidateId: null, ...base, geometry: poly() };
  const onHeld = { itemId: "c", hole: 1, action: "accept", candidateId: "model", ...base };

  it("C1: accept on a green item needs a candidateId that is one of its candidates", () => {
    expect(validateDecision(oldAccept, rv())).toMatch(/candidateId/);
    expect(validateDecision({ ...oldAccept, candidateId: "ghost" }, rv())).toMatch(/candidate/);
    expect(validateDecision({ ...oldAccept, candidateId: "osm" }, rv())).toBeNull();
  });
  it("C2: redraw on a flag item is refused", () => {
    expect(validateDecision(redrawFlag, rv())).toMatch(/green/);
    expect(validateDecision({ ...redrawFlag, itemId: "a", hole: 2 }, rv())).toBeNull();
  });
  it("C3: any decision on an undecidable item is refused", () => {
    expect(validateDecision(onHeld, rv())).toMatch(/cannot be decided/);
    expect(validateDecision({ ...onHeld, action: "reject", candidateId: null }, rv())).toMatch(/cannot be decided/);
  });
  it("C5: the same three decisions pass when stored (isNew=false)", () => {
    for (const d of [oldAccept, redrawFlag, onHeld]) expect(validateDecision(d, rv(), false), JSON.stringify(d)).toBeNull();
  });

  const file = (decisions: unknown[], extra: Record<string, unknown> = {}) => ({ schema: 1, rev: 1, orphaned: [], courseKey: K1, updatedAt: at, decisions, courseApproved: false, approvedAt: null, ...extra });
  it("C5: lenient keeps all three stale kinds in decisions (no orphan, nothing dropped)", () => {
    const r = parseOverrides(file([oldAccept, redrawFlag, onHeld]), rv(), "lenient");
    expect(r.ok && r.value.decisions.map((d) => d.itemId)).toEqual(["a", "b", "c"]);
    expect(r.ok && r.value.orphaned).toEqual([]);
  });
  it("C5: strict (every save) keeps stored stale decisions too", () => {
    expect(parseOverrides(file([oldAccept, redrawFlag, onHeld]), rv(), "strict").ok).toBe(true);
  });
  it("approval is cleared (lenient) / refused (strict) while a stale decision leaves an item open; an undecidable item does not block", () => {
    const good = [{ ...oldAccept, candidateId: "model" }, { itemId: "b", hole: 1, action: "accept", candidateId: null, ...base }];
    const approved = { courseApproved: true, approvedAt: at };
    expect(parseOverrides(file(good, approved), rv(), "strict").ok).toBe(true);
    expect(parseOverrides(file([oldAccept, good[1]], approved), rv(), "strict").ok).toBe(false);
    expect(parseOverrides(file([oldAccept, good[1]], approved), rv(), "lenient")).toMatchObject({ ok: true, value: { courseApproved: false } });
  });
});
