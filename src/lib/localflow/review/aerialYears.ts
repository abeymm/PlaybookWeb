// aerialYears.ts — the aerial "views" a course offers (current year + other years) and how Y cycles them. Pure.

import type { ImageLayer, ReviewDoc } from "./types";

export interface AerialView {
  /** Layer name the /layer/<name> route understands: "aerial" or "aerial_<year>". */
  layerName: string;
  year: number | null;
  isCurrent: boolean;
  layer: ImageLayer;
}

/** Current image first, then each other year (pack order: newest first). Empty without a current aerial. */
export function aerialViews(review: ReviewDoc): AerialView[] {
  const cur = review.layers.aerial;
  if (!cur) return [];
  return [
    { layerName: "aerial", year: cur.year, isCurrent: true, layer: cur },
    ...review.layers.aerialAlt.map((a) => ({ layerName: `aerial_${a.year}`, year: a.year, isCurrent: false, layer: a })),
  ];
}

/** Next (dir 1) or previous (dir -1) view index, wrapping; unchanged with fewer than two views. */
export function cycleView(index: number, count: number, dir: 1 | -1): number {
  if (count < 2) return 0;
  return (index + dir + count) % count;
}

export function badgeLabel(v: AerialView): string {
  const year = v.year === null ? "year unknown" : String(v.year);
  return v.isCurrent ? `${year} \u00b7 current` : year;
}
