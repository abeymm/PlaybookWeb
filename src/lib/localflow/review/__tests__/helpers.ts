import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import type { ReviewDoc } from "../types";

export const FIXTURE_ROOT = path.join(__dirname, "fixtures", "root");
export const K1 = "11111111-1111-4111-8111-111111111111";
export const K2 = "22222222-2222-4222-8222-222222222222";

/** Copy the fixture into a fresh temp dir so a test can write overrides without touching the repo. */
export function copyFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "review-fixture-"));
  fs.cpSync(FIXTURE_ROOT, dir, { recursive: true });
  return dir;
}

export function fixtureReview(key = K1): unknown {
  return JSON.parse(fs.readFileSync(path.join(FIXTURE_ROOT, "runs", key, "review", "review.json"), "utf8"));
}

export const ring = (cx: number, cy: number, d = 0.0001): number[][] => [
  [cx - d, cy - d], [cx + d, cy - d], [cx + d, cy + d], [cx - d, cy + d], [cx - d, cy - d],
];
export const poly = (cx = -100, cy = 40): GeoJSON.Polygon => ({ type: "Polygon", coordinates: [ring(cx, cy)] });

export function miniReview(): ReviewDoc {
  return {
    schema: 1, courseKey: K1, courseName: "X", state: "TX", verdict: "HOLD", needsReview: true,
    layers: { aerial: null, hillshade: null, osm: null, aerialAlt: [] },
    items: [
      { id: "a", hole: 2, kind: "green", codes: [], tier: "MINOR", vendorPoints: {}, defaultCandidate: "model",
        candidates: [{ id: "model", source: "model", geometry: poly(), metrics: {} }, { id: "osm", source: "osm", geometry: poly(-100.001), metrics: {} }] },
      { id: "b", hole: 1, kind: "flag", codes: [], tier: "MAJOR", vendorPoints: {}, defaultCandidate: null, candidates: [] },
      { id: "c", hole: 1, kind: "green", codes: [], tier: "MINOR", vendorPoints: {}, defaultCandidate: "model",
        candidates: [{ id: "model", source: "model", geometry: poly(), metrics: {} }] },
    ],
  };
}
