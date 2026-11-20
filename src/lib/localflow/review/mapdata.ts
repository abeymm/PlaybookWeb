// mapdata.ts — pure GeoJSON / bbox builders for the review map (client-safe).

import { bboxOfLngLats, mergeBbox, type Bbox } from "@/lib/coursedata/geo";
import type { ReviewItem } from "./types";

/** One colour per candidate slot (key 1 = first). */
export const CANDIDATE_COLORS = ["#00e5ff", "#ff4df0", "#ffd400", "#7cfc00", "#ff8c00", "#b388ff", "#ff5252", "#69f0ae", "#ffffff"] as const;
export const candidateColor = (index: number): string => CANDIDATE_COLORS[index % CANDIDATE_COLORS.length];
export const REDRAW_COLOR = "#ffffff";
export const OSM_OUTLINE_COLOR = "#ff9800";

const VENDOR_COLORS: Record<string, string> = {
  greenCentre: "#ffffff", greenFront: "#a0e0ff", greenBack: "#ffb0a0", teeFront: "#ffe066", teeBack: "#ffe066",
};

export interface OutlineOpts {
  item: ReviewItem;
  /** The candidate drawn thick + filled (the chosen one, else the default). */
  highlightId: string | null;
  /** A redrawn polygon saved for this item, if any. */
  redraw: GeoJSON.Polygon | null;
  /** The OSM layer, when its toggle is on. */
  osm: GeoJSON.FeatureCollection | null;
}

const feat = (geometry: GeoJSON.Geometry, color: string, width: number, dash: 0 | 1, fillOpacity: number): GeoJSON.Feature => ({
  type: "Feature", properties: { color, width, dash, fillOpacity }, geometry,
});

export function buildOutlinesFC(o: OutlineOpts): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (o.osm) {
    for (const f of o.osm.features) {
      if (f.geometry?.type === "Polygon" || f.geometry?.type === "MultiPolygon") features.push(feat(f.geometry, OSM_OUTLINE_COLOR, 1.5, 1, 0));
    }
  }
  o.item.candidates.forEach((c, i) => {
    const hi = c.id === o.highlightId;
    features.push(feat(c.geometry, candidateColor(i), hi ? 4 : 2, hi ? 0 : 1, hi ? 0.25 : 0.05));
  });
  if (o.redraw) features.push(feat(o.redraw, REDRAW_COLOR, 4, 0, 0.25));
  return { type: "FeatureCollection", features };
}

export function vendorPointList(item: ReviewItem): Array<{ label: string; lng: number; lat: number; color: string }> {
  return Object.entries(item.vendorPoints).map(([label, [lng, lat]]) => ({ label, lng, lat, color: VENDOR_COLORS[label] ?? "#ffffff" }));
}

/**
 * Where to look for an item: a green item frames its candidates and green points (tight); any other
 * item frames all vendor points plus the hole's own bbox.
 */
export function itemBbox(item: ReviewItem, holeBbox: Bbox | null): Bbox | null {
  let bbox: Bbox | null = null;
  for (const c of item.candidates) bbox = mergeBbox(bbox, bboxOfLngLats(c.geometry.coordinates[0]));
  const green = item.kind === "green";
  for (const [k, p] of Object.entries(item.vendorPoints)) {
    if (green && !k.startsWith("green")) continue;
    bbox = mergeBbox(bbox, bboxOfLngLats([p]));
  }
  if (!green || bbox === null) bbox = mergeBbox(bbox, holeBbox);
  return bbox;
}
