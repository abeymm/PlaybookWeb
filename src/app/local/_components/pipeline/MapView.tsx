"use client";

// MapView — the shared admin CourseMap drawn read-only for one hole, plus the facts line under it.
// Used by the board card (HoleMap) and the course page. No map instance exists until this is mounted.

import { memo } from "react";
import dynamic from "next/dynamic";
import type { FeatureClass } from "@/lib/coursedata/types";
import { mapFacts } from "@/lib/localflow/pipeline/format";
import { lowestConfidence, STYLED_CLASSES, type HoleMapData } from "@/lib/localflow/pipeline/holemap";
import type { HoleResponse } from "@/lib/localflow/pipeline/types";

const CourseMap = dynamic(() => import("@/app/admin/courses/[osmId]/_components/CourseMap"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center bg-black text-xs text-white/60">Loading map…</div>,
});

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const VISIBLE: Set<FeatureClass> = new Set(STYLED_CLASSES);
const noop = () => undefined;

export const MapView = memo(function MapView({ data, basemap, onNaipError }: { data: HoleMapData; basemap: "naip" | "osm"; onNaipError: () => void }) {
  return (
    <CourseMap
      mlgenFC={data.polygonFC}
      legacyFC={EMPTY_FC}
      centerlineFC={data.centerlineFC}
      boundaryFC={EMPTY_FC}
      bbox={data.bbox}
      visibleClasses={VISIBLE}
      rendition="mlgen"
      diff={false}
      basemap={basemap}
      selectedFid={null}
      editMode="view"
      drawClass="green"
      onSelectFeature={noop}
      onGeometryChange={noop}
      onDrawComplete={noop}
      onNaipError={onNaipError}
    />
  );
});

export function Facts({ hole, data }: { hole: HoleResponse; data: HoleMapData }) {
  const styled: Record<string, number> = {};
  for (const f of data.polygonFC.features) {
    const cls = String(f.properties?.cls);
    styled[cls] = (styled[cls] ?? 0) + 1;
  }
  const lines = mapFacts({ styled, unstyled: data.unstyled, centerlineSource: hole.centerlineSource, lowest: lowestConfidence(hole) });
  return <p className="break-words text-[11px] text-muted-foreground">{lines.join(" · ")}</p>;
}
