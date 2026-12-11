import { describe, it, expect } from "vitest";
import { parseHoleFile } from "../holefile";

const meta = { key: "11111111-1111-4111-8111-111111111111", hole: 5, writtenAt: "2026-12-10T23:00:00.000Z" };
const sq = (lat: number, lng: number): number[][] => [[lat, lng], [lat, lng + 0.001], [lat + 0.001, lng + 0.001], [lat + 0.001, lng]];
const poly = (lat: number, lng: number): number[][][] => [sq(lat, lng)];

const full = (): Record<string, unknown> => ({
  input_hash: "abc", hole: 99,
  frame: { ref: [37.42, -122.43] },
  classes: {
    green: [poly(37.4, -122.4), poly(37.41, -122.4)], bunker: [poly(37.42, -122.4)], tee: [poly(37.43, -122.4)], water: [poly(37.44, -122.4)],
    fairway: [poly(37.45, -122.4)], building: [poly(37.46, -122.4)], tree: [poly(37.47, -122.4)], rough: [poly(37.48, -122.4)],
    mystery: [poly(37.49, -122.4)],
  },
  classConfidence: { green: [{ labeler: 0.8772, specialist: 0.9853 }, { labeler: 0.5 }], tee: [{ labeler: 0.6032 }] },
  baseRough: [sq(37.5, -122.4)],
  refinedCenterline: [[37.4274, -122.4311], [37.4281, -122.4302]],
  centerlineSource: "model",
  timings: { fetch_s: 1.7, infer_s: 0.65 },
  imagery: [{ kind: "naip" }], secretThing: "x",
});

describe("parseHoleFile", () => {
  it("returns null for anything without a classes object", () => {
    for (const v of [null, undefined, 5, "x", [], {}, { classes: null }, { classes: [] }, { classes: "a" }]) expect(parseHoleFile(v, meta)).toBeNull();
  });
  it("passes every class through, unknown ones too, in file order with baseRough last", () => {
    const r = parseHoleFile(full(), meta);
    expect(r).not.toBeNull();
    expect(r?.polygons.map((p) => p.cls)).toEqual(["green", "green", "bunker", "tee", "water", "fairway", "building", "tree", "rough", "mystery", "baseRough"]);
    expect(r?.classCounts).toEqual({ green: 2, bunker: 1, tee: 1, water: 1, fairway: 1, building: 1, tree: 1, rough: 1, mystery: 1, baseRough: 1 });
  });
  it("swaps to [lng, lat] and closes rings", () => {
    const g = parseHoleFile(full(), meta)?.polygons[0];
    expect(g?.rings).toHaveLength(1);
    expect(g?.rings[0][0]).toEqual([-122.4, 37.4]);
    expect(g?.rings[0]).toHaveLength(5);
    expect(g?.rings[0][4]).toEqual(g?.rings[0][0]);
  });
  it("matches confidence by index; missing lists and values give null", () => {
    const r = parseHoleFile(full(), meta);
    expect(r?.polygons[0]).toMatchObject({ labeler: 0.8772, specialist: 0.9853 });
    expect(r?.polygons[1]).toMatchObject({ labeler: 0.5, specialist: null });
    expect(r?.polygons.find((p) => p.cls === "tee")).toMatchObject({ labeler: 0.6032, specialist: null });
    expect(r?.polygons.find((p) => p.cls === "tree")).toMatchObject({ labeler: null, specialist: null });
  });
  it("keeps only confidences that are finite numbers in [0, 1]", () => {
    const v = full();
    v.classConfidence = { green: [{ labeler: 1.5, specialist: "0.2" }, { labeler: -0.1, specialist: Number.NaN }, { labeler: 0, specialist: 1 }] };
    const g = parseHoleFile(v, meta)?.polygons.filter((p) => p.cls === "green");
    expect(g?.map((p) => [p.labeler, p.specialist])).toEqual([[null, null], [null, null]]);
    (v.classes as Record<string, unknown>).green = [poly(1, 1), poly(2, 2), poly(3, 3)];
    expect(parseHoleFile(v, meta)?.polygons[2]).toMatchObject({ labeler: 0, specialist: 1 });
  });
  it("missing classConfidence entirely gives nulls", () => {
    const v = full();
    delete v.classConfidence;
    expect(parseHoleFile(v, meta)?.polygons.every((p) => p.labeler === null && p.specialist === null)).toBe(true);
  });
  it("emits baseRough as ONE polygon with all its rings and null confidences", () => {
    const v = full();
    v.baseRough = [sq(37.5, -122.4), sq(37.6, -122.4)];
    const base = parseHoleFile(v, meta)?.polygons.filter((p) => p.cls === "baseRough");
    expect(base).toHaveLength(1);
    expect(base?.[0].rings).toHaveLength(2);
    expect(base?.[0]).toMatchObject({ labeler: null, specialist: null });
  });
  it("a missing or empty baseRough emits nothing", () => {
    const v = full();
    delete v.baseRough;
    expect(parseHoleFile(v, meta)?.classCounts.baseRough).toBeUndefined();
    v.baseRough = [];
    expect(parseHoleFile(v, meta)?.polygons.some((p) => p.cls === "baseRough")).toBe(false);
  });
  it("centerline: swapped, empty or missing gives []", () => {
    expect(parseHoleFile(full(), meta)?.centerline).toEqual([[-122.4311, 37.4274], [-122.4302, 37.4281]]);
    const v = full();
    v.refinedCenterline = [];
    expect(parseHoleFile(v, meta)?.centerline).toEqual([]);
    delete v.refinedCenterline;
    expect(parseHoleFile(v, meta)?.centerline).toEqual([]);
    v.refinedCenterline = "nope";
    expect(parseHoleFile(v, meta)?.centerline).toEqual([]);
  });
  it("skips bad points and unusable polygons without failing", () => {
    const v = full();
    v.classes = {
      green: [
        [[[37.4, -122.4], [37.4, -122.39], [91, -122.4], [37.41, 181], [Number.NaN, 1], ["a", "b"], [1], [37.41, -122.39]]],
        [[[37.4, -122.4], [37.4, -122.39]]],
        [],
        "oops",
        [[[91, 0], [92, 0], [93, 0]]],
      ],
      bunker: "not a list",
    };
    v.baseRough = [];
    const r = parseHoleFile(v, meta);
    expect(r?.polygons).toHaveLength(1);
    expect(r?.polygons[0].rings[0]).toEqual([[-122.4, 37.4], [-122.39, 37.4], [-122.39, 37.41], [-122.4, 37.4]]);
    expect(r?.classCounts).toEqual({ green: 1 });
  });
  it("skips a bad inner ring but keeps the polygon", () => {
    const v = full();
    v.classes = { green: [[sq(37.4, -122.4), [[1, 1]], sq(37.4001, -122.3999)]] };
    expect(parseHoleFile(v, meta)?.polygons[0].rings).toHaveLength(2);
  });
  it("keeps the class confidence aligned to the file index when an earlier polygon is skipped", () => {
    const v = full();
    v.classes = { green: [[[[1, 1]]], poly(37.4, -122.4)] };
    v.classConfidence = { green: [{ labeler: 0.1 }, { labeler: 0.9 }] };
    expect(parseHoleFile(v, meta)?.polygons[0].labeler).toBe(0.9);
  });
  it("bbox covers every emitted ring and the centerline; null when nothing emitted", () => {
    const v = full();
    v.classes = { green: [poly(37.4, -122.4)] };
    v.baseRough = [];
    v.refinedCenterline = [[37.3, -122.5], [37.4, -122.4]];
    const bb = parseHoleFile(v, meta)?.bbox;
    expect(bb?.[0]).toEqual([-122.5, 37.3]);
    expect(bb?.[1][0]).toBeCloseTo(-122.399, 9);
    expect(bb?.[1][1]).toBeCloseTo(37.401, 9);
    expect(parseHoleFile({ classes: {} }, meta)?.bbox).toBeNull();
    expect(parseHoleFile({ classes: {}, refinedCenterline: [[1, 2]] }, meta)?.bbox).toEqual([[2, 1], [2, 1]]);
  });
  it("uses the requested hole, key and writtenAt, never the file's own hole", () => {
    expect(parseHoleFile(full(), meta)).toMatchObject(meta);
  });
  it("timings keep only finite numbers; centerlineSource only strings", () => {
    const v = full();
    v.timings = { fetch_s: 1.5, bad: "2", nan: Number.NaN, nul: null, ok: 0 };
    v.centerlineSource = 7;
    const r = parseHoleFile(v, meta);
    expect(r?.timings).toEqual({ fetch_s: 1.5, ok: 0 });
    expect(r?.centerlineSource).toBeNull();
    expect(parseHoleFile({ classes: {} }, meta)?.timings).toEqual({});
    expect(parseHoleFile(full(), meta)?.centerlineSource).toBe("model");
  });
  it("returns picked fields only", () => {
    const r = parseHoleFile(full(), meta) as unknown as Record<string, unknown>;
    expect(Object.keys(r).sort()).toEqual(["bbox", "centerline", "centerlineSource", "classCounts", "hole", "key", "polygons", "timings", "writtenAt"]);
    const text = JSON.stringify(r);
    for (const leaked of ["imagery", "naip", "secretThing", "input_hash", "frame"]) expect(text).not.toContain(leaked);
  });
  it("counts classes named like Object.prototype members and __proto__ as any other name", () => {
    const classes = JSON.parse(`{"constructor":[${JSON.stringify(poly(37.4, -122.4))}],"__proto__":[${JSON.stringify(poly(37.41, -122.4))}],"toString":[${JSON.stringify(poly(37.42, -122.4))}]}`);
    const r = parseHoleFile({ classes }, meta);
    expect(r).not.toBeNull();
    expect(Object.entries(r?.classCounts ?? {}).sort()).toEqual([["__proto__", 1], ["constructor", 1], ["toString", 1]]);
    expect(Object.getPrototypeOf(r?.classCounts)).toBe(Object.prototype);
  });
  it("timings keep a key named __proto__ as data", () => {
    const r = parseHoleFile({ classes: {}, timings: JSON.parse('{"__proto__": 2, "constructor": 3}') }, meta);
    expect(Object.entries(r?.timings ?? {}).sort()).toEqual([["__proto__", 2], ["constructor", 3]]);
  });
});
