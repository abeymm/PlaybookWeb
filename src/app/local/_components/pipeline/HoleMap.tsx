"use client";

// HoleMap — the last hole built, drawn read-only on the shared admin CourseMap (raw model output).
// Each card has its own map instance. The map box is only mounted while a hole exists and the map is shown.

import { memo, useCallback, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import type { FeatureClass } from "@/lib/coursedata/types";
import { mapFacts } from "@/lib/localflow/pipeline/format";
import { holeToMapData, lowestConfidence, pickHoleToShow, STYLED_CLASSES, type HoleMapData } from "@/lib/localflow/pipeline/holemap";
import type { CurrentCard, HoleResponse } from "@/lib/localflow/pipeline/types";
import { useHoleData } from "./useHoleData";

const CourseMap = dynamic(() => import("@/app/admin/courses/[osmId]/_components/CourseMap"), {
  ssr: false,
  loading: () => <div className="flex h-full items-center justify-center bg-black text-xs text-white/60">Loading map…</div>,
});

const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
const VISIBLE: Set<FeatureClass> = new Set(STYLED_CLASSES);
const noop = () => undefined;

const MapView = memo(function MapView({ data, basemap, onNaipError }: { data: HoleMapData; basemap: "naip" | "osm"; onNaipError: () => void }) {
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

function Facts({ hole, data }: { hole: HoleResponse; data: HoleMapData }) {
  const styled: Record<string, number> = {};
  for (const f of data.polygonFC.features) {
    const cls = String(f.properties?.cls);
    styled[cls] = (styled[cls] ?? 0) + 1;
  }
  const lines = mapFacts({ styled, unstyled: data.unstyled, centerlineSource: hole.centerlineSource, lowest: lowestConfidence(hole) });
  return <p className="text-[11px] text-muted-foreground">{lines.join(" · ")}</p>;
}

export default function HoleMap({
  card,
  runId,
  selected,
  pollStamp,
  onFollowLatest,
}: {
  card: CurrentCard;
  runId: string;
  selected: number | null;
  pollStamp: string;
  onFollowLatest: () => void;
}) {
  const [basemap, setBasemap] = useState<"naip" | "osm">("naip");
  const [open, setOpen] = useState(true);
  const shown = pickHoleToShow({ selected, holes: card.holes });
  const n = shown?.n ?? null;
  const { hole, notReady } = useHoleData(runId, card.key, card.attempt, n, pollStamp);
  const onNaipError = useCallback(() => setBasemap("osm"), []);
  const data = useMemo(() => (hole ? holeToMapData(hole) : null), [hole]);
  const label = hole ? hole.hole : n;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{label === null ? "Hole map" : `Hole ${label} · raw model output`}</span>
        {shown?.from === "selected" && <button type="button" onClick={onFollowLatest} className="underline">Follow latest</button>}
        {shown?.from === "earlier" && <span>from an earlier attempt</span>}
        <button type="button" onClick={() => setOpen((v) => !v)} className="ml-auto underline">{open ? "Hide map" : "Show map"}</button>
      </div>
      {n === null && open && (
        <div className="flex h-[280px] items-center justify-center rounded border border-border text-xs text-muted-foreground">No hole built yet.</div>
      )}
      {n !== null && open && (
        <div className="h-[280px] overflow-hidden rounded border border-border [&_.maplibregl-ctrl-attrib]:text-[10px] [&_.maplibregl-ctrl-attrib]:leading-tight">
          {data ? (
            <MapView data={data} basemap={basemap} onNaipError={onNaipError} />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">{notReady ? `hole ${n} not ready yet` : "Loading hole…"}</div>
          )}
        </div>
      )}
      {n !== null && notReady && data && <p className="text-[11px] text-amber-700 dark:text-amber-300">hole {n} not ready yet</p>}
      {open && hole && data && <Facts hole={hole} data={data} />}
    </div>
  );
}
