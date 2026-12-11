// mergedfile.ts — pure: the pipeline's `runs/<key>/course_nosam.json` -> MergedResponse (picked fields only).
// The file is big, so only `merged`, `mergedConfidence` and `counts` are read; `holes`, `imagery` and anything else is ignored.
// Same layout and rules as a hole file (see holefile.ts): points are [lat, lng] and swapped in lib/coursedata/geo.ts only.

import { bboxOfLngLats } from "@/lib/coursedata/geo";
import { classPolygons, isObj } from "./holefile";
import type { MergeCount, MergedResponse } from "./types";

const count = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

function pickCounts(raw: unknown): Record<string, MergeCount> {
  if (!isObj(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).flatMap(([cls, c]) => (isObj(c) && count(c.raw) && count(c.merged) ? [[cls, { raw: c.raw, merged: c.merged }]] : [])),
  );
}

/** Turn a parsed merged file into the console's MergedResponse. null when `value` is not an object with a `merged` object. */
export function parseMergedFile(value: unknown, meta: { key: string; writtenAt: string; stale: boolean }): MergedResponse | null {
  if (!isObj(value) || !isObj(value.merged)) return null;
  const polygons = classPolygons(value.merged, value.mergedConfidence);
  return {
    key: meta.key, writtenAt: meta.writtenAt, stale: meta.stale, polygons,
    bbox: polygons.length === 0 ? null : bboxOfLngLats(polygons.flatMap((p) => p.rings.flat())),
    counts: pickCounts(value.counts),
  };
}
