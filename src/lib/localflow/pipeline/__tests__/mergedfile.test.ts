import { describe, it, expect } from "vitest";
import { parseMergedFile } from "../mergedfile";

const meta = { key: "11111111-1111-4111-8111-111111111111", writtenAt: "2026-12-10T23:00:00.000Z", stale: false };
const sq = (lat: number, lng: number): number[][] => [[lat, lng], [lat, lng + 0.001], [lat + 0.001, lng + 0.001], [lat + 0.001, lng]];
const poly = (lat: number, lng: number): number[][][] => [sq(lat, lng)];

const full = (): Record<string, unknown> => ({
  courseKey: "x", holes: { "1": { classes: {} } },
  merged: { green: [poly(37.0, -122.0), poly(37.01, -122.0)], bunker: [poly(37.02, -122.0)] },
  mergedConfidence: { green: [{ labeler: 0.9, specialist: 0.8 }, null] },
  counts: { green: { raw: 5, merged: 2 }, bunker: { raw: 1, merged: 1 } },
  imagery: [{ kind: "naip" }], secretThing: "x",
});

describe("parseMergedFile", () => {
  it("returns null without a merged object", () => {
    for (const v of [null, undefined, 3, "x", [], {}, { merged: [] }, { merged: null }]) expect(parseMergedFile(v, meta)).toBeNull();
  });
  it("picks polygons ([lng, lat]), confidence, counts, bbox and the meta", () => {
    const r = parseMergedFile(full(), meta);
    expect(r).not.toBeNull();
    expect(r?.key).toBe(meta.key);
    expect(r?.writtenAt).toBe(meta.writtenAt);
    expect(r?.stale).toBe(false);
    expect(r?.polygons.map((p) => p.cls)).toEqual(["green", "green", "bunker"]);
    expect(r?.polygons[0].rings[0][0]).toEqual([-122.0, 37.0]);
    expect(r?.polygons[0]).toMatchObject({ labeler: 0.9, specialist: 0.8 });
    expect(r?.polygons[1]).toMatchObject({ labeler: null, specialist: null });
    expect(r?.counts).toEqual({ green: { raw: 5, merged: 2 }, bunker: { raw: 1, merged: 1 } });
    expect(r?.bbox).toEqual([[-122.0, 37.0], [-121.999, 37.021]]);
  });
  it("carries the stale flag from the meta", () => {
    expect(parseMergedFile(full(), { ...meta, stale: true })?.stale).toBe(true);
  });
  it("returns picked fields only", () => {
    const text = JSON.stringify(parseMergedFile({ ...full(), golfapiId: "FAKE-ID-1" }, meta));
    expect(text).not.toMatch(/secretThing|imagery|golfapiId|FAKE-ID-1|holes|courseKey/);
  });
  it("skips bad points and bad polygons", () => {
    const r = parseMergedFile({ merged: { green: [[[[37.0, -122.0], [1, "x"], [37.0, -121.99], [37.01, -121.99]]], [[[1, 2]]], "bad", []], tee: "no" } }, meta);
    expect(r?.polygons).toHaveLength(1);
    expect(r?.polygons[0].rings[0]).toHaveLength(4);
  });
  it("empty merged gives no polygons, a null bbox and no counts", () => {
    expect(parseMergedFile({ merged: {} }, meta)).toMatchObject({ polygons: [], bbox: null, counts: {} });
  });
  it("keeps a counts entry only when raw and merged are finite non-negative integers", () => {
    const counts = {
      ok: { raw: 3, merged: 1 }, zero: { raw: 0, merged: 0 }, neg: { raw: -1, merged: 0 }, frac: { raw: 1.5, merged: 1 },
      nan: { raw: null, merged: 1 }, str: { raw: "3", merged: 1 }, missing: { raw: 2 }, inf: { raw: 1e999, merged: 1 }, arr: [1, 2], num: 5,
    };
    expect(parseMergedFile({ merged: {}, counts }, meta)?.counts).toEqual({ ok: { raw: 3, merged: 1 }, zero: { raw: 0, merged: 0 } });
    expect(parseMergedFile({ merged: {}, counts: [1] }, meta)?.counts).toEqual({});
  });
  it("a missing mergedConfidence leaves confidence null", () => {
    const file = full();
    delete file.mergedConfidence;
    expect(parseMergedFile(file, meta)?.polygons[0]).toMatchObject({ labeler: null, specialist: null });
  });
});
