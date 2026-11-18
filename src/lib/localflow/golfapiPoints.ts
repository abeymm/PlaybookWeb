// golfapiPoints.ts — SERVER-ONLY. The GolfAPI held-out points the evaluation checks (green front/centre/back,
// tee front/back per hole), read from a run dir's raw vendor coordinates so the /local editor can draw them.
// Codes mirror golfapi/golfapi_db.py: poi Green=1, Tee Front=11, Tee Back=12; location F=1, C=2, B=3.

import fs from "node:fs";
import path from "node:path";

export type GolfapiPointKind = "greenFront" | "greenCenter" | "greenBack" | "teeFront" | "teeBack";

export interface GolfapiPoint {
  hole: number;
  kind: GolfapiPointKind;
  /** Short map label, e.g. "18 green centre". */
  label: string;
  lat: number;
  lng: number;
}

const GREEN_BY_LOCATION: Record<number, [GolfapiPointKind, string]> = {
  1: ["greenFront", "green front"],
  2: ["greenCenter", "green centre"],
  3: ["greenBack", "green back"],
};
const POI_GREEN = 1;
const POI_TEE_FRONT = 11;
const POI_TEE_BACK = 12;

interface RawRow {
  poi?: unknown;
  location?: unknown;
  hole?: unknown;
  latitude?: unknown;
  longitude?: unknown;
}

function classify(poi: number, location: number): [GolfapiPointKind, string] | null {
  if (poi === POI_GREEN) return GREEN_BY_LOCATION[location] ?? null;
  if (poi === POI_TEE_FRONT) return ["teeFront", "tee front"];
  if (poi === POI_TEE_BACK) return ["teeBack", "tee back"];
  return null;
}

/** Raw API coordinate rows -> the named points the evaluation uses; other rows (markers, hazards) are skipped. */
export function rawCoordsToPoints(rows: unknown): GolfapiPoint[] {
  if (!Array.isArray(rows)) return [];
  const out: GolfapiPoint[] = [];
  for (const r of rows as RawRow[]) {
    const hole = Number(r.hole);
    const lat = Number(r.latitude);
    const lng = Number(r.longitude);
    if (!Number.isInteger(hole) || hole < 1 || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (typeof r.latitude !== "number" || typeof r.longitude !== "number") continue;
    const named = classify(Number(r.poi), Number(r.location));
    if (!named) continue;
    out.push({ hole, kind: named[0], label: `${hole} ${named[1]}`, lat, lng });
  }
  return out;
}

/** Points of a run dir (`<runDir>/seed/raw/coordinates-*.json`), or null when the dir has no raw coordinates. */
export function loadGolfapiPoints(runDir: string): GolfapiPoint[] | null {
  const rawDir = path.join(runDir, "seed", "raw");
  let file: string | undefined;
  try {
    file = fs.readdirSync(rawDir).find((f) => /^coordinates-.*\.json$/.test(f));
  } catch {
    return null;
  }
  if (!file) return null;
  try {
    const body = JSON.parse(fs.readFileSync(path.join(rawDir, file), "utf8")) as { coordinates?: unknown };
    return rawCoordsToPoints(body.coordinates);
  } catch {
    return null;
  }
}
