"use client";

// CourseHole — the chosen hole drawn on the shared map with its facts. The map is mounted only once a hole is chosen.
// A three-button toggle switches the shapes between this hole's raw model output, the whole course's merged shapes and the final course file.

import { useCallback, useMemo, useState } from "react";
import { timingFacts } from "@/lib/localflow/pipeline/format";
import { holeToMapData, mergedToMapData } from "@/lib/localflow/pipeline/holemap";
import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";
import { cn } from "@/lib/utils";
import { Facts, MapView } from "./MapView";
import { useHoleData } from "./useHoleData";
import { useCourseShapes } from "./useMergedData";

type View = "raw" | "merged" | "final";
const VIEWS: { id: View; label: string }[] = [
  { id: "raw", label: "Raw (this hole)" },
  { id: "merged", label: "Merged (course)" },
  { id: "final", label: "Final (course)" },
];
const AMBER = "text-[11px] text-amber-700 dark:text-amber-300";

export default function CourseHole({
  runId,
  courseKey,
  attempt,
  n,
  pollStamp,
  merge,
  final,
}: {
  runId: string;
  courseKey: string;
  attempt: number | null;
  n: number | null;
  pollStamp: string;
  merge: CourseDetailResponse["merge"];
  final: CourseDetailResponse["final"];
}) {
  const [basemap, setBasemap] = useState<"naip" | "osm">("naip");
  const { hole, notReady } = useHoleData(runId, courseKey, attempt ?? 0, n, pollStamp);
  const onNaipError = useCallback(() => setBasemap("osm"), []);
  const [chosen, setChosen] = useState<View>("raw");
  const view: View = (chosen === "merged" && merge === null) || (chosen === "final" && final === null) ? "raw" : chosen;
  const isMerged = view === "merged";
  const isFinal = view === "final";
  const isCourse = isMerged || isFinal;
  const { data: merged, notReady: mergedNotReady } = useCourseShapes("merged", runId, courseKey, isMerged, merge?.writtenAt ?? null, pollStamp);
  const { data: finalData, notReady: finalNotReady } = useCourseShapes("final", runId, courseKey, isFinal, final?.writtenAt ?? null, pollStamp);
  const rawData = useMemo(() => (hole ? holeToMapData(hole) : null), [hole]);
  const mergedData = useMemo(() => (merged ? mergedToMapData(merged, hole) : null), [merged, hole]);
  const finalMap = useMemo(() => (finalData ? mergedToMapData(finalData, hole) : null), [finalData, hole]);
  const data = isMerged ? mergedData : isFinal ? finalMap : rawData;
  const timings = hole && !isCourse ? timingFacts(hole.timings) : "";

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="text-xs font-medium">{n === null ? "Hole map" : `Hole ${hole?.hole ?? n} · ${isMerged ? "merged across holes" : isFinal ? "final course" : "raw model output"}`}</div>
      <div className="flex flex-wrap gap-1">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={view === v.id}
            disabled={(v.id === "merged" && merge === null) || (v.id === "final" && final === null)}
            title={v.id === "merged" && merge === null ? "Not merged yet" : v.id === "final" && final === null ? "Not written yet" : undefined}
            onClick={() => setChosen(v.id)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs disabled:cursor-not-allowed disabled:opacity-50",
              view === v.id ? "border-primary bg-accent font-medium" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {v.label}
          </button>
        ))}
        {merge === null && <span className="self-center text-[11px] text-muted-foreground">Not merged yet</span>}
        {final === null && <span className="self-center text-[11px] text-muted-foreground">Not written yet</span>}
      </div>
      {n === null ? (
        <div className="flex h-[300px] items-center justify-center rounded border border-border text-xs text-muted-foreground xl:h-[420px]">No hole built yet.</div>
      ) : (
        <div className="h-[300px] overflow-hidden rounded border border-border xl:h-[420px] [&_.maplibregl-ctrl-attrib]:text-[10px] [&_.maplibregl-ctrl-attrib]:leading-tight">
          {data ? (
            <MapView data={data} basemap={basemap} onNaipError={onNaipError} />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">{isMerged ? (mergedNotReady ? "merged shapes not ready yet" : "Loading merged shapes…") : isFinal ? (finalNotReady ? "final course not ready yet" : "Loading final course…") : notReady ? `hole ${n} not ready yet` : "Loading hole…"}</div>
          )}
        </div>
      )}
      {isMerged && n !== null && (
        <>
          <p className="text-[11px] text-muted-foreground">All holes&apos; shapes after the merge. Later steps (greens, tees, trees) still change the course.</p>
          {merge?.stale && <p className={AMBER}>This merged file is from an earlier attempt.</p>}
        </>
      )}
      {isFinal && n !== null && (
        <>
          <p className="text-[11px] text-muted-foreground">The course file as last written.</p>
          {final?.stale && <p className={AMBER}>This course file is from an earlier attempt.</p>}
          {final?.cleanup && <p className="text-[11px] text-muted-foreground">Cleanup record: shapes are cut at {final.cleanup.limitM} m from every hole centre line. The part beyond it is removed; a shape wholly beyond it is removed whole.</p>}
        </>
      )}
      {n !== null && notReady && data && <p className={AMBER}>hole {n} not ready yet</p>}
      {hole && rawData && !isCourse && <Facts hole={hole} data={rawData} />}
      {timings && <p className="break-words text-[11px] text-muted-foreground">{timings}</p>}
    </div>
  );
}
