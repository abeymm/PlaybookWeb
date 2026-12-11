import { describe, expect, it } from "vitest";
import { toPolygonFC, centerlineFC } from "@/app/admin/courses/[osmId]/_components/mapdata";
import type { HoleProgress, HoleResponse } from "../types";
import { builtHoles, holeFetchKey, parseHoleParam, stepHole, holeToMapData, lowestConfidence, nextFailedTick, pickHoleToShow, STYLED_CLASSES } from "../holemap";

const RING: [number, number][] = [[-100, 40], [-100.001, 40], [-100.001, 40.001], [-100, 40]];
const HOLE_RING: [number, number][] = [[-100.0002, 40.0002], [-100.0004, 40.0002], [-100.0004, 40.0004], [-100.0002, 40.0002]];

const hole = (over: Partial<HoleResponse> = {}): HoleResponse => ({
  key: "k",
  hole: 7,
  writtenAt: "2026-12-10T00:00:00Z",
  polygons: [],
  centerline: [],
  centerlineSource: null,
  bbox: null,
  classCounts: {},
  timings: {},
  ...over,
});

const poly = (cls: string, labeler: number | null = null, specialist: number | null = null) => ({
  cls,
  rings: [RING],
  labeler,
  specialist,
});

describe("holeToMapData", () => {
  it("emits the same feature shape the map reads (props fid, cls; Polygon)", () => {
    const md = holeToMapData(hole({ polygons: [poly("green")] }));
    const expected = toPolygonFC([{ fid: "h7-green-0", cls: "green", ring: RING }]);
    expect(md.polygonFC).toEqual(expected);
    expect(md.unstyled).toEqual([]);
  });

  it("keeps inner rings and gives unique stable ids", () => {
    const withInner = { cls: "water", rings: [RING, HOLE_RING], labeler: null, specialist: null };
    const md = holeToMapData(hole({ polygons: [poly("green"), poly("green"), withInner] }));
    const ids = md.polygonFC.features.map((f) => f.properties?.fid);
    expect(ids).toEqual(["h7-green-0", "h7-green-1", "h7-water-0"]);
    const water = md.polygonFC.features[2].geometry as GeoJSON.Polygon;
    expect(water.coordinates).toHaveLength(2);
    expect(holeToMapData(hole({ polygons: [poly("green"), poly("green"), withInner] })).polygonFC).toEqual(md.polygonFC);
  });

  it("lists classes the map has no style for, with counts, and does not draw them", () => {
    const md = holeToMapData(hole({ polygons: [poly("green"), poly("baseRough"), poly("building"), poly("building")] }));
    expect(md.polygonFC.features).toHaveLength(1);
    expect(md.unstyled).toEqual([{ cls: "baseRough", count: 1 }, { cls: "building", count: 2 }]);
  });

  it("styles every class the map has a style for", () => {
    expect([...STYLED_CLASSES].sort()).toEqual(["bunker", "fairway", "green", "rough", "tee", "tree", "water"]);
  });

  it("handles an empty hole", () => {
    const md = holeToMapData(hole());
    expect(md.polygonFC.features).toEqual([]);
    expect(md.centerlineFC.features).toEqual([]);
    expect(md.bbox).toBeNull();
    expect(md.unstyled).toEqual([]);
  });

  it("builds the centerline like the map expects, empty for one point", () => {
    const line: [number, number][] = [[-100, 40], [-100.001, 40.001]];
    const md = holeToMapData(hole({ centerline: line }));
    const expected = centerlineFC({ centerlineCoordinates: line.map(([lng, lat]) => ({ lat, lng })) } as never);
    expect(md.centerlineFC).toEqual(expected);
    expect(holeToMapData(hole({ centerline: [[-100, 40]] })).centerlineFC.features).toEqual([]);
  });

  it("passes the bbox through", () => {
    const bbox: [[number, number], [number, number]] = [[-100.1, 39.9], [-100, 40]];
    expect(holeToMapData(hole({ bbox })).bbox).toEqual(bbox);
  });
});

describe("pickHoleToShow", () => {
  const holes = (over: Partial<HoleProgress>): HoleProgress => ({
    expected: 18, done: [], kept: [], lastHole: null, lastKeptHole: null, ...over,
  });
  it("selected hole when built", () => {
    expect(pickHoleToShow({ selected: 3, holes: holes({ done: [3, 4], lastHole: 4 }) })).toEqual({ n: 3, from: "selected" });
    expect(pickHoleToShow({ selected: 2, holes: holes({ kept: [2], lastKeptHole: 2 }) })).toEqual({ n: 2, from: "selected" });
  });
  it("latest when nothing selected", () => {
    expect(pickHoleToShow({ selected: null, holes: holes({ done: [4], lastHole: 4, lastKeptHole: 9 }) })).toEqual({ n: 4, from: "latest" });
  });
  it("selected but not built falls back to latest", () => {
    expect(pickHoleToShow({ selected: 8, holes: holes({ done: [4], lastHole: 4 }) })).toEqual({ n: 4, from: "latest" });
  });
  it("earlier when only kept", () => {
    expect(pickHoleToShow({ selected: null, holes: holes({ kept: [9], lastKeptHole: 9 }) })).toEqual({ n: 9, from: "earlier" });
  });
  it("null when nothing", () => {
    expect(pickHoleToShow({ selected: null, holes: holes({}) })).toBeNull();
  });
});

describe("lowestConfidence", () => {
  it("returns the smallest non-null value with its class", () => {
    const h = hole({ polygons: [poly("green", 0.9, 0.8), poly("bunker", null, 0.4), poly("tee", 0.6, null)] });
    expect(lowestConfidence(h)).toEqual({ cls: "bunker", value: 0.4 });
  });
  it("null when none", () => {
    expect(lowestConfidence(hole({ polygons: [poly("green")] }))).toBeNull();
    expect(lowestConfidence(hole())).toBeNull();
  });
});

describe("holeFetchKey", () => {
  const base = { run: "r1", key: "k1", attempt: 1, n: 4, failedTick: null };
  it("same inputs give the same key", () => {
    expect(holeFetchKey({ ...base })).toBe(holeFetchKey({ ...base }));
  });
  it("a change in run, key, attempt or n changes the key", () => {
    const k = holeFetchKey(base);
    expect(holeFetchKey({ ...base, run: "r2" })).not.toBe(k);
    expect(holeFetchKey({ ...base, key: "k2" })).not.toBe(k);
    expect(holeFetchKey({ ...base, attempt: 2 })).not.toBe(k);
    expect(holeFetchKey({ ...base, n: 5 })).not.toBe(k);
  });
  it("run and key cannot run together into a collision", () => {
    expect(holeFetchKey({ ...base, run: "a|b", key: "c" })).not.toBe(holeFetchKey({ ...base, run: "a", key: "b|c" }));
  });
  it("after a failure a new poll stamp changes the key; the same stamp does not", () => {
    const a = holeFetchKey({ ...base, failedTick: "t1" });
    expect(holeFetchKey({ ...base, failedTick: "t2" })).not.toBe(a);
    expect(holeFetchKey({ ...base, failedTick: "t1" })).toBe(a);
    expect(a).not.toBe(holeFetchKey(base));
  });
  it("success returns to the base key", () => {
    expect(holeFetchKey({ ...base, failedTick: null })).toBe(holeFetchKey(base));
  });
});

describe("nextFailedTick", () => {
  it("is null with no failure", () => {
    expect(nextFailedTick(null, "t1")).toBeNull();
  });
  it("stays on the tick of the failed fetch while no newer poll arrived", () => {
    expect(nextFailedTick({ stamp: "t1", tried: null }, "t1")).toBeNull();
    expect(nextFailedTick({ stamp: "t2", tried: "t2" }, "t2")).toBe("t2");
  });
  it("moves to the new poll stamp after a poll arrived", () => {
    expect(nextFailedTick({ stamp: "t1", tried: null }, "t2")).toBe("t2");
  });
});

describe("builtHoles", () => {
  it("merges done and kept, sorted and unique", () => {
    expect(builtHoles({ done: [5, 2], kept: [2, 9, 1] })).toEqual([1, 2, 5, 9]);
  });
  it("is empty with none", () => {
    expect(builtHoles({ done: [], kept: [] })).toEqual([]);
  });
});

describe("stepHole", () => {
  const built = [2, 5, 9];
  it("moves to the next and previous built hole", () => {
    expect(stepHole(built, 5, 1)).toBe(9);
    expect(stepHole(built, 5, -1)).toBe(2);
  });
  it("stays at the ends", () => {
    expect(stepHole(built, 9, 1)).toBe(9);
    expect(stepHole(built, 2, -1)).toBe(2);
  });
  it("starts at the first built hole when none is chosen", () => {
    expect(stepHole(built, null, 1)).toBe(2);
    expect(stepHole(built, null, -1)).toBe(2);
  });
  it("finds the nearest built hole when current is not built", () => {
    expect(stepHole(built, 6, 1)).toBe(9);
    expect(stepHole(built, 6, -1)).toBe(5);
  });
  it("returns null with no built holes", () => {
    expect(stepHole([], null, 1)).toBeNull();
  });
});

describe("parseHoleParam", () => {
  const built = [1, 18];
  it("accepts a built hole", () => {
    expect(parseHoleParam("18", built)).toBe(18);
  });
  it("rejects junk, zero, 100, not built and null", () => {
    for (const v of ["abc", "0", "100", "5", "1.5", "", "-1", "1e1", null]) expect(parseHoleParam(v, built)).toBeNull();
  });
});
