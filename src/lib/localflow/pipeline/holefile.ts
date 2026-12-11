// holefile.ts — pure: the pipeline's `runs/<key>/holes/NN.json` -> HoleResponse (picked fields only).
// The file stores points as [lat, lng]; the swap to [lng, lat] happens in lib/coursedata/geo.ts, nowhere else.
// A file of the wrong shape is "not ready" (null), never an exception. Bad points and polygons are skipped.

import { bboxOfLngLats, latLngPairToLngLat, latLngRingToLngLats, type LngLat } from "@/lib/coursedata/geo";
import type { HolePolygon, HoleResponse, LngLatPair } from "./types";

export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The converted point when `p` is a [lat, lng] pair with latitude in [-90, 90] and longitude in [-180, 180]. */
function validPoint(p: unknown): LngLat | null {
  const q = Array.isArray(p) ? latLngPairToLngLat(p) : null;
  return q !== null && Math.abs(q[0]) <= 180 && Math.abs(q[1]) <= 90 ? q : null;
}

/** A closed [lng, lat] ring from raw [lat, lng] pairs, or null with fewer than 3 valid points. */
function toRing(raw: unknown): LngLat[] | null {
  if (!Array.isArray(raw)) return null;
  const good = raw.filter((p) => validPoint(p) !== null);
  return good.length >= 3 ? latLngRingToLngLats(good) : null;
}

/** Rings of one polygon; null when the outer (first) ring is unusable. Unusable inner rings are dropped. */
function toRings(raw: unknown): LngLat[][] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const outer = toRing(raw[0]);
  if (outer === null) return null;
  return [outer, ...raw.slice(1).flatMap((r) => { const ring = toRing(r); return ring ? [ring] : []; })];
}

export const unit = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1 ? v : null);

function confidenceOf(conf: unknown, i: number): { labeler: number | null; specialist: number | null } {
  const c = Array.isArray(conf) ? conf[i] : undefined;
  return isObj(c) ? { labeler: unit(c.labeler), specialist: unit(c.specialist) } : { labeler: null, specialist: null };
}

export function classPolygons(classes: Record<string, unknown>, confidence: unknown): HolePolygon[] {
  const conf = isObj(confidence) ? confidence : {};
  return Object.entries(classes).flatMap(([cls, list]) => {
    if (!Array.isArray(list)) return [];
    return list.flatMap((raw, i) => {
      const rings = toRings(raw);
      return rings ? [{ cls, rings, ...confidenceOf(conf[cls], i) }] : [];
    });
  });
}

function baseRoughPolygon(raw: unknown): HolePolygon[] {
  const rings = toRings(raw);
  return rings ? [{ cls: "baseRough", rings, labeler: null, specialist: null }] : [];
}

function centerlineOf(raw: unknown): LngLatPair[] {
  return Array.isArray(raw) ? raw.flatMap((p) => { const q = validPoint(p); return q ? [q] : []; }) : [];
}

function numbersOnly(raw: unknown): Record<string, number> {
  if (!isObj(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === "number" && Number.isFinite(e[1])));
}

/**
 * Turn a parsed hole file into the console's HoleResponse. null when `value` is not an object with a `classes` object.
 * Polygons come in the file's class order, then `baseRough` last as one polygon. Only picked fields are returned;
 * the file's own `hole` field is ignored in favour of the requested number.
 */
export function parseHoleFile(value: unknown, meta: { key: string; hole: number; writtenAt: string }): HoleResponse | null {
  if (!isObj(value) || !isObj(value.classes)) return null;
  const polygons = [...classPolygons(value.classes, value.classConfidence), ...baseRoughPolygon(value.baseRough)];
  const centerline = centerlineOf(value.refinedCenterline);
  const counts = new Map<string, number>();
  for (const p of polygons) counts.set(p.cls, (counts.get(p.cls) ?? 0) + 1);
  const classCounts: Record<string, number> = Object.fromEntries(counts);
  const points = [...polygons.flatMap((p) => p.rings.flat()), ...centerline];
  const bbox = polygons.length === 0 && centerline.length === 0 ? null : bboxOfLngLats(points);
  return {
    key: meta.key, hole: meta.hole, writtenAt: meta.writtenAt, polygons, centerline,
    centerlineSource: typeof value.centerlineSource === "string" ? value.centerlineSource : null,
    bbox, classCounts, timings: numbersOnly(value.timings),
  };
}
