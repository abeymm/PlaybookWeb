import { describe, it, expect } from "vitest";
import { parseFinalFile } from "../finalfile";

const meta = { key: "11111111-1111-4111-8111-111111111111", writtenAt: "2026-12-10T23:00:00.000Z", stale: false };
const sq = (lat: number, lng: number): { lat: number; lng: number }[] => [
  { lat, lng }, { lat, lng: lng + 0.001 }, { lat: lat + 0.001, lng: lng + 0.001 }, { lat: lat + 0.001, lng },
];
const feat = (id: string, golf: string, lat: number, lng: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  osmId: id, golfFeatureType: golf, tags: { golf }, coordinates: sq(lat, lng), ...extra,
});
const course = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  features: [
    feat("f1", "green", 37.0, -122.0, { confidence: { labeler: 0.9, specialist: 0.8 } }),
    feat("f2", "bunker", 37.01, -122.0),
    feat("f3", "water_hazard", 37.02, -122.0),
    feat("f4", "tree", 37.03, -122.0),
  ],
  holes: [{ holeNumber: 1, featureIds: ["f1", "f2"], centerlineCoordinates: [{ lat: 37, lng: -122 }] }, { holeNumber: 2, featureIds: ["f2", "f3"] }],
  generator: { source: "x" },
  ...over,
});
const parse = (c: unknown) => parseFinalFile(c, meta);

describe("parseFinalFile", () => {
  it("returns null unless the value is an array whose first item has a features array", () => {
    for (const v of [null, undefined, 3, "x", {}, [], [null], [{}], [{ features: {} }], { features: {} }]) expect(parse(v), JSON.stringify(v)).toBeNull();
  });
  it("accepts the array form and a bare course object", () => {
    expect(parse([course()])).not.toBeNull();
    expect(parse(course())).not.toBeNull();
  });
  it("picks polygons ([lng, lat], closed outer ring only), classes, confidence, bbox and the meta", () => {
    const r = parse([course()]);
    expect(r?.key).toBe(meta.key);
    expect(r?.writtenAt).toBe(meta.writtenAt);
    expect(r?.polygons.map((p) => p.cls)).toEqual(["green", "bunker", "water", "tree"]);
    expect(r?.polygons[0].rings).toHaveLength(1);
    expect(r?.polygons[0].rings[0][0]).toEqual([-122.0, 37.0]);
    expect(r?.polygons[0].rings[0].at(-1)).toEqual([-122.0, 37.0]);
    expect(r?.polygons[0]).toMatchObject({ labeler: 0.9, specialist: 0.8 });
    expect(r?.polygons[1]).toMatchObject({ labeler: null, specialist: null });
    expect(r?.bbox).toEqual([[-122.0, 37.0], [-121.999, 37.031]]);
  });
  it("counts features per class and the ones no hole lists", () => {
    const r = parse([course()]);
    expect(r?.counts).toEqual({ green: 1, bunker: 1, water: 1, tree: 1 });
    expect(r?.unowned).toBe(1);
  });
  it("counts a feature without a known class under 'other', and one without an osmId as unowned", () => {
    const c = course({ features: [feat("f1", "mystery", 37, -122), { tags: {}, coordinates: sq(37, -122) }], holes: [{ featureIds: ["f1"] }] });
    const r = parse(c);
    expect(r?.counts).toEqual({ other: 2 });
    expect(r?.unowned).toBe(1);
  });
  it("skips bad points and bad polygons but still counts the feature", () => {
    const bad = feat("f1", "green", 37, -122, { coordinates: [{ lat: 37, lng: -122 }, { lat: 37, lng: -121.99 }, { lat: "x", lng: 1 }, null, { lat: 95, lng: 0 }] });
    const ok = feat("f2", "green", 37.01, -122);
    const r = parse(course({ features: [bad, ok, feat("f3", "tee", 37, -122, { coordinates: "no" })], holes: [] }));
    expect(r?.polygons).toHaveLength(1);
    expect(r?.counts).toEqual({ green: 2, tee: 1 });
    expect(r?.unowned).toBe(3);
  });
  it("has no bbox without shapes", () => {
    expect(parse(course({ features: [] }))).toMatchObject({ polygons: [], bbox: null, counts: {}, unowned: 0 });
  });
  it("ignores confidence that is out of range or not numbers", () => {
    const r = parse(course({ features: [feat("f1", "green", 37, -122, { confidence: { labeler: 7, specialist: "x" } })] }));
    expect(r?.polygons[0]).toMatchObject({ labeler: null, specialist: null });
  });
  it("reads the cleanup record only when every number is well formed", () => {
    const rel = { limitM: 50, dropped: { tree: 3, green: 0 }, treesCut: 4, lines: 2 };
    expect(parse(course({ generator: { relevance: rel } }))?.cleanup).toEqual(rel);
    expect(parse(course())?.cleanup).toBeNull();
    for (const bad of [
      { ...rel, limitM: "50" }, { ...rel, limitM: -1 }, { ...rel, limitM: Number.NaN }, { ...rel, treesCut: 1.5 }, { ...rel, lines: -2 },
      { ...rel, dropped: [] }, { ...rel, dropped: { tree: "3" } }, { ...rel, dropped: { tree: -1 } }, { limitM: 50 }, "x", null,
    ]) expect(parse(course({ generator: { relevance: bad } }))?.cleanup, JSON.stringify(bad)).toBeNull();
    expect(parse(course({ generator: "x" }))?.cleanup).toBeNull();
  });
  it("carries the stale flag from the meta", () => {
    expect(parseFinalFile(course(), { ...meta, stale: true })?.stale).toBe(true);
    expect(parse(course())?.stale).toBe(false);
  });
  it("keeps only known class names as keys of the cleanup `dropped` record", () => {
    const M = "LEAK-MARKER";
    const rel = { limitM: 50, dropped: { tree: 2, other: 1, [M]: 5, [`${M}-2`]: 1 }, treesCut: 1, lines: 1 };
    const r = parse(course({ generator: { relevance: rel } }));
    expect(r?.cleanup).toEqual({ limitM: 50, dropped: { tree: 2, other: 1 }, treesCut: 1, lines: 1 });
    expect(JSON.stringify(r)).not.toContain(M);
  });
  it("reads the optional cut, added, keptWhole and floorM2 keys of the cleanup record", () => {
    const base = { limitM: 50, dropped: { tree: 1 }, treesCut: 0, lines: 1 };
    const rel = { ...base, cut: { bunker: 1, fairway: 5 }, added: { fairway: 2 }, keptWhole: { tee: 1 }, floorM2: 25 };
    expect(parse(course({ generator: { relevance: rel } }))?.cleanup).toEqual(rel);
    const old = parse(course({ generator: { relevance: base } }))?.cleanup;
    expect(old).toEqual(base);
    for (const k of ["cut", "added", "keptWhole", "floorM2"]) expect(old).not.toHaveProperty(k);
  });
  it("ignores hostile values of the optional cleanup keys", () => {
    const M = "LEAK-MARKER";
    const base = { limitM: 50, dropped: { tree: 1 }, treesCut: 0, lines: 1 };
    const bads: unknown[] = ["x", 3, null, [], [1], { bunker: "1" }, { bunker: -1 }, { bunker: 1.5 }, { bunker: { a: 1 } }, { bunker: [1] }, { bunker: 1e300 }, { bunker: Number.NaN }];
    for (const bad of bads) {
      const c = parse(course({ generator: { relevance: { ...base, cut: bad, added: bad, keptWhole: bad } } }))?.cleanup;
      expect(c, JSON.stringify(bad)).toEqual(base);
    }
    for (const bad of ["25", -1, 0, Number.NaN, Infinity, [25], { a: 1 }, null]) {
      expect(parse(course({ generator: { relevance: { ...base, floorM2: bad } } }))?.cleanup, String(bad)).toEqual(base);
    }
    const r = parse(course({ generator: { relevance: { ...base, cut: { green: 2, [M]: 4 }, mystery: M } } }));
    expect(r?.cleanup).toEqual({ ...base, cut: { green: 2 } });
    expect(JSON.stringify(r)).not.toContain(M);
  });
  it("builds confidence from the two picked numbers only", () => {
    const M = "LEAK-MARKER";
    const r = parse(course({ features: [feat("f1", "green", 37, -122, { confidence: { labeler: 0.5, specialist: 0.6, [M]: M } })] }));
    expect(r?.polygons[0]).toEqual({ cls: "green", rings: expect.any(Array), labeler: 0.5, specialist: 0.6 });
    expect(JSON.stringify(r)).not.toContain(M);
  });
  it("never returns a vendor id or any field it did not pick", () => {
    const M = "LEAK-MARKER";
    const f = feat(M, "green", 37, -122, {
      id: M, teeId: M, courseId: M, centerlineId: M, golfapiId: M, apiCourseId: M, extra: M, centroid: { lat: M, lng: M }, tags: { golf: "green", name: M },
    });
    const h = { holeNumber: 1, id: M, osmId: M, courseId: M, centerlineId: M, featureIds: [M], apiCourseId: M, extraHole: M, centerlineCoordinates: [{ lat: 37, lng: -122, note: M }] };
    const c = course({
      features: [f], holes: [h], osmId: M, id: M, apiCourseId: M, apiClubId: M, extraCourse: M, name: M,
      generator: { source: M, relevance: { limitM: 50, dropped: { tree: 1 }, treesCut: 1, lines: 1, extra: M }, other: M },
    });
    const r = parse([c]);
    expect(r?.polygons).toHaveLength(1);
    expect(r?.unowned).toBe(0);
    expect(JSON.stringify(r)).not.toContain(M);
  });
});
