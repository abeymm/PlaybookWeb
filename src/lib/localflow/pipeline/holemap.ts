// holemap.ts — pure helpers that turn one HoleResponse into what the shared CourseMap draws (no React).
// The GeoJSON shapes match mapdata.ts (toPolygonFC / centerlineFC): polygon props { fid, cls }, centerline props { kind }.

import { ALL_CLASSES } from "@/lib/coursedata/featureTags";
import type { Bbox } from "@/lib/coursedata/geo";
import type { FeatureClass } from "@/lib/coursedata/types";
import type { HoleProgress, HoleResponse, MergedResponse } from "./types";

/** Classes the map has a style for. Anything else is listed as text, never drawn. */
export const STYLED_CLASSES: ReadonlySet<FeatureClass> = new Set(ALL_CLASSES);

export interface HoleMapData {
  polygonFC: GeoJSON.FeatureCollection;
  centerlineFC: GeoJSON.FeatureCollection;
  bbox: Bbox | null;
  unstyled: { cls: string; count: number }[];
}

function isStyled(cls: string): cls is FeatureClass {
  return (STYLED_CLASSES as ReadonlySet<string>).has(cls);
}

/**
 * Map data for one hole's polygons. The map draws one fill layer in feature order, so `rough` (which may overlap trees) is
 * emitted first, then every other class in its given order (a stable partition): rough is always the bottom layer. Shape ids
 * (`fid`) come from a per-class counter and do not depend on this order.
 */
export function holeToMapData(hole: HoleResponse): HoleMapData {
  const seen: Record<string, number> = {};
  const unstyled = new Map<string, number>();
  const features: GeoJSON.Feature[] = [];
  for (const p of hole.polygons) {
    if (!isStyled(p.cls)) {
      unstyled.set(p.cls, (unstyled.get(p.cls) ?? 0) + 1);
      continue;
    }
    if (p.rings.length === 0) continue;
    const index = seen[p.cls] ?? 0;
    seen[p.cls] = index + 1;
    features.push({
      type: "Feature",
      properties: { fid: `h${hole.hole}-${p.cls}-${index}`, cls: p.cls },
      geometry: { type: "Polygon", coordinates: p.rings },
    });
  }
  const ordered = [...features.filter((f) => f.properties?.cls === "rough"), ...features.filter((f) => f.properties?.cls !== "rough")];
  const line: GeoJSON.Feature[] =
    hole.centerline.length > 1
      ? [{ type: "Feature", properties: { kind: "primary" }, geometry: { type: "LineString", coordinates: hole.centerline } }]
      : [];
  return {
    polygonFC: { type: "FeatureCollection", features: ordered },
    centerlineFC: { type: "FeatureCollection", features: line },
    bbox: hole.bbox,
    unstyled: [...unstyled].map(([cls, count]) => ({ cls, count })),
  };
}

export type HoleShown = { n: number; from: "selected" | "latest" | "earlier" };

/** The hole to draw: the user's pick if built, else the newest of this attempt, else the newest kept one. */
export function pickHoleToShow({ selected, holes }: { selected: number | null; holes: HoleProgress }): HoleShown | null {
  if (selected !== null && (holes.done.includes(selected) || holes.kept.includes(selected))) {
    return { n: selected, from: "selected" };
  }
  if (holes.lastHole !== null) return { n: holes.lastHole, from: "latest" };
  if (holes.lastKeptHole !== null) return { n: holes.lastKeptHole, from: "earlier" };
  return null;
}

/** The smallest labeler or specialist confidence over all shapes, with its class; null when none is set. */
export function lowestConfidence(hole: HoleResponse): { cls: string; value: number } | null {
  let best: { cls: string; value: number } | null = null;
  for (const p of hole.polygons) {
    for (const v of [p.labeler, p.specialist]) {
      if (v !== null && (best === null || v < best.value)) best = { cls: p.cls, value: v };
    }
  }
  return best;
}

/** The key of one hole fetch: a fetch runs when it changes. `failedTick` is null normally, else the board poll stamp to retry at. */
export function holeFetchKey({ run, key, attempt, n, failedTick }: { run: string; key: string; attempt: number; n: number; failedTick: string | null }): string {
  return JSON.stringify(failedTick === null ? [run, key, attempt, n] : [run, key, attempt, n, failedTick]);
}

/**
 * The `failedTick` to use now. `failure` is null while no fetch failed; else `stamp` is the board poll stamp when it failed
 * and `tried` the tick that fetch used. A poll newer than the failure moves the tick to that poll; until then it stays put.
 */
export function nextFailedTick(failure: { stamp: string; tried: string | null } | null, pollStamp: string): string | null {
  if (failure === null) return null;
  return pollStamp !== failure.stamp ? pollStamp : failure.tried;
}

/** Sorted unique hole numbers that have a hole file (done or kept). */
export function builtHoles(holes: Pick<HoleProgress, "done" | "kept">): number[] {
  return [...new Set([...holes.done, ...holes.kept])].sort((a, b) => a - b);
}

/** The next (dir 1) or previous (dir -1) built hole; stays at the ends; the first built hole when `current` is null. */
export function stepHole(built: number[], current: number | null, dir: 1 | -1): number | null {
  if (built.length === 0) return null;
  if (current === null) return built[0];
  const next = dir === 1 ? built.find((n) => n > current) : [...built].reverse().find((n) => n < current);
  return next ?? (built.includes(current) ? current : dir === 1 ? built[built.length - 1] : built[0]);
}

/** The `hole` url parameter as a built hole number (1 to 99), else null. */
export function parseHoleParam(value: string | null, built: number[]): number | null {
  if (value === null || !/^\d{1,2}$/.test(value)) return null;
  const n = Number(value);
  return built.includes(n) ? n : null;
}

/**
 * Map data for a course-level view (merged or final): the course shapes plus the CURRENT hole's centerline. The camera is the current hole's own
 * bbox (the merged bbox only while there is no hole), so a hole change moves the camera and nothing refetches the merged set.
 */
export function mergedToMapData(merged: Pick<MergedResponse, "key" | "polygons" | "bbox">, hole: HoleResponse | null): HoleMapData {
  // `hole: 0` keeps the shape ids the same for every hole.
  const base = holeToMapData({ ...(hole ?? EMPTY_HOLE), hole: 0, key: merged.key, polygons: merged.polygons });
  return { ...base, bbox: hole?.bbox ?? merged.bbox };
}

/** The key of one merged fetch: it runs once per run, course and merged file write time, and again at each retry tick (see `nextFailedTick`). */
export const mergedFetchKey = (run: string, key: string, writtenAt: string, failedTick: string | null = null): string =>
  JSON.stringify(failedTick === null ? [run, key, writtenAt] : [run, key, writtenAt, failedTick]);

const EMPTY_HOLE: HoleResponse = { key: "", hole: 0, writtenAt: "", polygons: [], centerline: [], centerlineSource: null, bbox: null, classCounts: {}, timings: {} };
