import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { rawCoordsToPoints, loadGolfapiPoints } from "../golfapiPoints";

// GolfAPI raw codes (golfapi/golfapi_db.py): poi Green=1, Tee Front=11, Tee Back=12, markers etc.; location F=1, C=2, B=3.
const row = (poi: number, location: number, hole: number, latitude: number, longitude: number) => ({
  poi, location, sideFW: 2, hole, latitude, longitude,
});

describe("rawCoordsToPoints", () => {
  it("names the green front/centre/back and tee front/back points per hole", () => {
    const pts = rawCoordsToPoints([
      row(1, 1, 18, 36.1880443, -115.297201),
      row(1, 2, 18, 36.1879345, -115.2974364),
      row(1, 3, 18, 36.1878354, -115.297661),
      row(11, 2, 18, 36.1883471, -115.2940072),
      row(12, 2, 18, 36.1879498, -115.2929718),
    ]);
    expect(pts.map((p) => p.kind)).toEqual(["greenFront", "greenCenter", "greenBack", "teeFront", "teeBack"]);
    expect(pts.every((p) => p.hole === 18)).toBe(true);
    expect(pts[1]).toMatchObject({ lat: 36.1879345, lng: -115.2974364, label: "18 green centre" });
    expect(pts[3].label).toBe("18 tee front");
  });

  it("skips markers, hazards and other points the evaluation does not use", () => {
    const pts = rawCoordsToPoints([row(3, 2, 1, 36.1, -115.1), row(6, 2, 1, 36.1, -115.1), row(1, 2, 1, 36.2, -115.2)]);
    expect(pts.map((p) => p.kind)).toEqual(["greenCenter"]);
  });

  it("ignores rows without finite coordinates or a hole number", () => {
    const pts = rawCoordsToPoints([
      { poi: 1, location: 2, hole: 1, latitude: "x", longitude: -115 },
      { poi: 1, location: 2, hole: 0, latitude: 36, longitude: -115 },
      row(1, 2, 2, 36.3, -115.3),
    ] as never);
    expect(pts).toHaveLength(1);
    expect(pts[0].hole).toBe(2);
  });

  it("returns an empty list for a missing body", () => {
    expect(rawCoordsToPoints(undefined)).toEqual([]);
    expect(rawCoordsToPoints([])).toEqual([]);
  });
});

describe("loadGolfapiPoints", () => {
  it("reads seed/raw/coordinates-*.json of a run dir", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-points-"));
    fs.mkdirSync(path.join(dir, "seed", "raw"), { recursive: true });
    fs.writeFileSync(
      path.join(dir, "seed", "raw", "coordinates-0121.json"),
      JSON.stringify({ coordinates: [row(1, 2, 5, 36.4, -115.4)] }),
    );
    const pts = loadGolfapiPoints(dir);
    expect(pts).toHaveLength(1);
    expect(pts?.[0]).toMatchObject({ hole: 5, kind: "greenCenter" });
  });

  it("returns null when the run dir has no raw coordinates", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gp-points-"));
    expect(loadGolfapiPoints(dir)).toBeNull();
  });
});
