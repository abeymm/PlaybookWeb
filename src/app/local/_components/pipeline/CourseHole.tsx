"use client";

// CourseHole — the chosen hole drawn on the shared map with its facts. The map is mounted only once a hole is chosen.

import { useCallback, useMemo, useState } from "react";
import { timingFacts } from "@/lib/localflow/pipeline/format";
import { holeToMapData } from "@/lib/localflow/pipeline/holemap";
import { Facts, MapView } from "./MapView";
import { useHoleData } from "./useHoleData";

export default function CourseHole({
  runId,
  courseKey,
  attempt,
  n,
  pollStamp,
}: {
  runId: string;
  courseKey: string;
  attempt: number | null;
  n: number | null;
  pollStamp: string;
}) {
  const [basemap, setBasemap] = useState<"naip" | "osm">("naip");
  const { hole, notReady } = useHoleData(runId, courseKey, attempt ?? 0, n, pollStamp);
  const onNaipError = useCallback(() => setBasemap("osm"), []);
  const data = useMemo(() => (hole ? holeToMapData(hole) : null), [hole]);
  const timings = hole ? timingFacts(hole.timings) : "";

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="text-xs font-medium">{n === null ? "Hole map" : `Hole ${hole?.hole ?? n} · raw model output`}</div>
      {n === null ? (
        <div className="flex h-[300px] items-center justify-center rounded border border-border text-xs text-muted-foreground xl:h-[420px]">No hole built yet.</div>
      ) : (
        <div className="h-[300px] overflow-hidden rounded border border-border xl:h-[420px] [&_.maplibregl-ctrl-attrib]:text-[10px] [&_.maplibregl-ctrl-attrib]:leading-tight">
          {data ? (
            <MapView data={data} basemap={basemap} onNaipError={onNaipError} />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">{notReady ? `hole ${n} not ready yet` : "Loading hole…"}</div>
          )}
        </div>
      )}
      {n !== null && notReady && data && <p className="text-[11px] text-amber-700 dark:text-amber-300">hole {n} not ready yet</p>}
      {hole && data && <Facts hole={hole} data={data} />}
      {timings && <p className="break-words text-[11px] text-muted-foreground">{timings}</p>}
    </div>
  );
}
