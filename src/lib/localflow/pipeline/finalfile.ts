// finalfile.ts — pure: the pipeline's final course file `runs/<key>/cache/<key>.json` -> FinalResponse (picked fields only).
// The file is a JSON array with one course. A feature's outer ring is a flat list of {lat, lng} objects (the file stores no inner
// rings), converted to [lng, lat] by lib/coursedata/geo.ts. Ids (course, hole and feature `osmId`/`id`/..., vendor ids) are read
// only to tell which features a hole lists; none is returned. A file of the wrong shape is "not ready" (null), never an exception.

import { ALL_CLASSES, classFromTags } from "@/lib/coursedata/featureTags";
import { bboxOfLngLats, closeRing, coordsToRing, type LngLat } from "@/lib/coursedata/geo";
import { isObj, unit } from "./holefile";
import type { FinalCleanup, FinalResponse, HolePolygon } from "./types";

const OTHER = "other";
/** The only class names a `dropped` key may carry: the known classes and the parser's own "other". */
const KNOWN_CLASSES: ReadonlySet<string> = new Set<string>([...ALL_CLASSES, OTHER]);
const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

/** A closed [lng, lat] outer ring from `{lat, lng}` objects, or null with fewer than 3 valid points. Bad points are dropped. */
function outerRing(raw: unknown): LngLat[] | null {
  if (!Array.isArray(raw)) return null;
  const good = raw.flatMap((p) => {
    if (!isObj(p) || typeof p.lat !== "number" || typeof p.lng !== "number") return [];
    return Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? [{ lat: p.lat, lng: p.lng }] : [];
  });
  return good.length >= 3 ? closeRing(coordsToRing(good)) : null;
}

function classOf(tags: unknown): string {
  if (!isObj(tags)) return OTHER;
  const strings = Object.fromEntries(Object.entries(tags).filter((e): e is [string, string] => typeof e[1] === "string"));
  return classFromTags(strings) ?? OTHER;
}

function polygonOf(f: Record<string, unknown>, cls: string): HolePolygon[] {
  const ring = outerRing(f.coordinates);
  if (ring === null) return [];
  const c = isObj(f.confidence) ? f.confidence : {};
  return [{ cls, rings: [ring], labeler: unit(c.labeler), specialist: unit(c.specialist) }];
}

/** The ids that some hole lists in `featureIds`. Used to test membership only. */
function listedIds(holes: unknown): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(holes)) return ids;
  for (const h of holes) if (isObj(h) && Array.isArray(h.featureIds)) for (const id of h.featureIds) if (typeof id === "string") ids.add(id);
  return ids;
}

/** An optional per-class count record: known class names only; absent unless it is an object whose every value is a safe non-negative integer. */
function classCounts(v: unknown): Record<string, number> | undefined {
  if (!isObj(v)) return undefined;
  const entries = Object.entries(v);
  if (!entries.every((e): e is [string, number] => count(e[1]) && Number.isSafeInteger(e[1]))) return undefined;
  return Object.fromEntries(entries.filter(([cls]) => KNOWN_CLASSES.has(cls)));
}

/** `generator.relevance` when every number is well formed; else null. */
function cleanupOf(generator: unknown): FinalCleanup | null {
  return cleanupOfRelevance(isObj(generator) ? generator.relevance : null);
}

/** A cleanup record (the final file's `generator.relevance`, or the same shape in a ledger summary) when every number is well formed; else null. */
export function cleanupOfRelevance(raw: unknown): FinalCleanup | null {
  const r = isObj(raw) ? raw : null;
  if (r === null || typeof r.limitM !== "number" || !Number.isFinite(r.limitM) || r.limitM < 0 || !count(r.treesCut) || !count(r.lines) || !isObj(r.dropped)) return null;
  const entries = Object.entries(r.dropped);
  if (!entries.every((e): e is [string, number] => count(e[1]))) return null;
  const cut = classCounts(r.cut);
  const added = classCounts(r.added);
  const keptWhole = classCounts(r.keptWhole);
  const floorM2 = typeof r.floorM2 === "number" && Number.isFinite(r.floorM2) && r.floorM2 > 0 ? r.floorM2 : undefined;
  return {
    limitM: r.limitM, dropped: Object.fromEntries(entries.filter(([cls]) => KNOWN_CLASSES.has(cls))), treesCut: r.treesCut, lines: r.lines,
    ...(cut && { cut }), ...(added && { added }), ...(keptWhole && { keptWhole }), ...(floorM2 !== undefined && { floorM2 }),
  };
}

/** Turn a parsed final file into the console's FinalResponse. null when `value` is not an array (or object) holding a course with a `features` array. */
export function parseFinalFile(value: unknown, meta: { key: string; writtenAt: string; stale: boolean }): FinalResponse | null {
  const course = Array.isArray(value) ? value[0] : value;
  if (!isObj(course) || !Array.isArray(course.features)) return null;
  const listed = listedIds(course.holes);
  const counts: Record<string, number> = {};
  let unowned = 0;
  const polygons = course.features.flatMap((f): HolePolygon[] => {
    if (!isObj(f)) return [];
    const cls = classOf(f.tags);
    counts[cls] = (counts[cls] ?? 0) + 1;
    if (typeof f.osmId !== "string" || !listed.has(f.osmId)) unowned++;
    return polygonOf(f, cls);
  });
  return {
    key: meta.key, writtenAt: meta.writtenAt, stale: meta.stale, polygons,
    bbox: polygons.length === 0 ? null : bboxOfLngLats(polygons.flatMap((p) => p.rings.flat())),
    counts, unowned, cleanup: cleanupOf(course.generator),
  };
}
