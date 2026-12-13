"use client";

// CourseDetail — /local/pipeline/course/<key>?run=<id>[&hole=<n>]: one course in full. Polls the course route
// (fast while the course is running in a live run, else slowly) and keeps the last good data when a poll fails.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { courseHref, coursePollMs } from "@/lib/localflow/pipeline/format";
import { builtHoles, parseHoleParam, pickHoleToShow, stepHole } from "@/lib/localflow/pipeline/holemap";
import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";
import RemovedCourse, { UploadLine } from "./ArchivePanel";
import AttemptsTable from "./AttemptsTable";
import CourseHeader, { BackLink } from "./CourseHeader";
import CourseHole from "./CourseHole";
import HoleGrid from "./HoleGrid";
import LogTail from "./LogTail";
import FinalTable from "./FinalTable";
import MergeTable from "./MergeTable";
import QcSection from "./QcSection";
import StageStrip from "./StageStrip";
import { usePolling } from "./usePolling";

function useArrowKeys(onStep: (dir: 1 | -1) => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (t instanceof Element && t.closest(".maplibregl-map")) return; // the map uses the arrow keys itself
      if (e.key === "ArrowLeft" || e.key === "j" || e.key === "J") onStep(-1);
      else if (e.key === "ArrowRight" || e.key === "k" || e.key === "K") onStep(1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStep]);
}

function Body({ detail, hole, setHole }: { detail: CourseDetailResponse; hole: number | null; setHole: (n: number | null) => void }) {
  const [showLog, setShowLog] = useState(false);
  const built = useMemo(() => builtHoles(detail.holes), [detail.holes]);
  const shown = pickHoleToShow({ selected: hole, holes: detail.holes });
  const n = shown?.n ?? null;
  const onStep = useCallback((dir: 1 | -1) => {
    const next = stepHole(built, n, dir);
    if (next !== null && next !== n) setHole(next); // same hole (first/last): leave "Follow latest" alone
  }, [built, n, setHole]);
  useArrowKeys(onStep);
  const running = detail.lane === "current";
  const removed = detail.archive?.local === "removed"; // the folder is gone: no hole maps, the saved facts are shown instead

  return (
    <>
      <UploadLine detail={detail} />
      {removed && <RemovedCourse detail={detail} />}
      {!removed && <StageStrip stages={detail.stages} showSeconds />}
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-2">
        {!removed && <div className="flex min-w-0 flex-col gap-3">
          <HoleGrid holes={detail.holes} shown={n} onPick={setHole} />
          {running && (
            <button type="button" aria-pressed={hole === null} onClick={() => setHole(null)} className="self-start rounded-full border border-border px-2 py-0.5 text-xs aria-pressed:border-primary aria-pressed:bg-accent">
              Follow latest
            </button>
          )}
          <CourseHole runId={detail.run.id} courseKey={detail.key} attempt={detail.attempt} n={n} pollStamp={detail.generatedAt} merge={detail.merge} final={detail.final} />
        </div>}
        <div className="flex min-w-0 flex-col gap-4">
          {!removed && <QcSection qc={detail.qc} built={built} onPick={setHole} />}
          <AttemptsTable attempts={detail.attempts} />
          {detail.merge && <MergeTable merge={detail.merge} />}
          {detail.final && <FinalTable final={detail.final} />}
          {detail.hasLog && (
            <div className="min-w-0">
              <button type="button" onClick={() => setShowLog((v) => !v)} className="text-xs underline">{showLog ? "Hide log" : "Show log"}</button>
              {showLog && <LogTail runId={detail.run.id} courseKey={detail.key} poll={running} />}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Message({ runId, text }: { runId: string | null; text: string }) {
  return (
    <div data-fluid className="flex min-w-0 flex-col gap-2 p-6">
      {runId && <BackLink runId={runId} />}
      <p className="break-words text-sm text-muted-foreground">{text}</p>
    </div>
  );
}

export default function CourseDetail({ courseKey }: { courseKey: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const runId = params.get("run");
  const url = runId ? `/local/api/pipeline/course?run=${encodeURIComponent(runId)}&key=${encodeURIComponent(courseKey)}` : null;
  const { data, error } = usePolling<CourseDetailResponse>(url, coursePollMs);
  const built = useMemo(() => (data ? builtHoles(data.holes) : []), [data]);
  const hole = parseHoleParam(params.get("hole"), built);
  const setHole = useCallback((n: number | null) => {
    if (runId) router.replace(n === null ? courseHref(runId, courseKey) : courseHref(runId, courseKey, n), { scroll: false });
  }, [router, runId, courseKey]);

  if (!runId) return <Message runId={null} text="No run chosen. Open a course from the board." />;
  if (!data && error) {
    return <Message runId={runId} text={error.status === 404 ? "Course or run not found." : `Failed to load: ${error.message}`} />;
  }
  if (!data) return <Message runId={runId} text="Loading…" />;
  return (
    <div data-fluid className="flex min-w-0 flex-col gap-4 p-6">
      <CourseHeader detail={data} />
      {error && <p className="text-xs text-muted-foreground">last update failed: {error.message}</p>}
      <Body detail={data} hole={hole} setHole={setHole} />
    </div>
  );
}
