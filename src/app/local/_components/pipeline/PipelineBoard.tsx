"use client";

// PipelineBoard — /local/pipeline: a run board with Stop and Resume. Runs list every 5 s; the board every 2 s while
// a run is live (else 10 s). Both keep the last good data when a poll fails.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/app/admin/_components/states";
import { setOpenRun } from "@/lib/localflow/pipeline/openRun";
import { fastUntilFor, pickDefaultRun, pollMs, RESUME_FAST_MS } from "@/lib/localflow/pipeline/format";
import type { BoardResponse, ControlAction, RunsResponse } from "@/lib/localflow/pipeline/types";
import CounterStrip from "./CounterStrip";
import CourseTable from "./CourseTable";
import CurrentLane from "./CurrentLane";
import NewRunButton from "./NewRunButton";
import RunControlBar from "./RunControlBar";
import RunPicker from "./RunPicker";
import { type PollError, usePolling } from "./usePolling";

const RUNS_POLL_MS = 5000;
const SETTING_HINT = "The setting LOCAL_PIPELINE_RUNS_ROOT must hold the absolute path of the data folder with the batch run folders.";

function ErrorBlock({ error }: { error: PollError }) {
  return (
    <div className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
      <div>{error.message}</div>
      {error.status === 503 && <div className="mt-1">{SETTING_HINT}</div>}
    </div>
  );
}

function Lanes({ board }: { board: BoardResponse }) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <CourseTable key={board.run.id} rows={board.courses} runId={board.run.id} resumable={board.control.resumable} />
      <CurrentLane cards={board.current} runId={board.run.id} pollStamp={board.generatedAt} />
    </div>
  );
}

export default function PipelineBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const runsPoll = usePolling<RunsResponse>("/local/api/pipeline/runs", RUNS_POLL_MS);
  const runs = runsPoll.data?.runs ?? null;
  const uploadReady = runsPoll.data?.uploadReady === true;
  const drive = { ready: runsPoll.data?.driveReady === true, reason: runsPoll.data?.driveReason ?? null };
  const selected = runs ? pickDefaultRun(runs, params.get("run")) : null;
  // Layout effect: the header link must update before the browser paints after a run switch.
  useLayoutEffect(() => {
    setOpenRun(selected);
    return () => setOpenRun(null);
  }, [selected]);
  const boardUrl = selected ? `/local/api/pipeline/board?run=${encodeURIComponent(selected)}` : null;
  const fastUntil = useRef<{ run: string; until: number } | null>(null);
  const selectedRef = useRef<string | null>(null);
  useEffect(() => {
    selectedRef.current = selected;
  });
  const boardInterval = useCallback(
    (b: BoardResponse | null) => pollMs(b, fastUntilFor(fastUntil.current, selected), Date.now()),
    [selected]
  );
  const boardPoll = usePolling<BoardResponse>(boardUrl, boardInterval);
  const board = boardPoll.data;
  const staleError = runsPoll.error ?? boardPoll.error;

  const onControlDone = (action: ControlAction, runId: string) => {
    if (runId !== selectedRef.current) return; // a late answer for another run
    if (action === "resume" || action === "start") fastUntil.current = { run: runId, until: Date.now() + RESUME_FAST_MS };
    boardPoll.refetch();
  };

  const select = (id: string) => router.replace(`/local/pipeline?run=${encodeURIComponent(id)}`);
  const [startingRun, setStartingRun] = useState<string | null>(null);
  const created = (id: string) => {
    setStartingRun(id);
    runsPoll.refetch();
    select(id);
  };

  return (
    <div data-fluid className="flex min-w-0 flex-col gap-4 p-6">
      <h1 className="text-lg font-semibold">Pipeline</h1>
      {!runs && !runsPoll.error && <div className="text-sm text-muted-foreground">Loading…</div>}
      {!runs && runsPoll.error && <ErrorBlock error={runsPoll.error} />}
      {runs && runs.length === 0 && (
        <EmptyState
          title="No runs found"
          hint="The setting LOCAL_PIPELINE_RUNS_ROOT must hold the absolute path of the data folder with the batch run folders. A run appears as soon as its state/run.json exists."
        />
      )}
      {runs && runs.length === 0 && <div><NewRunButton runs={runs} openRun={null} uploadReady={uploadReady} drive={drive} onCreated={created} /></div>}
      {runs && runs.length > 0 && (
        <>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <RunPicker runs={runs} selected={selected} run={board?.run ?? null} onSelect={select} />
            <NewRunButton runs={runs} openRun={selected} uploadReady={uploadReady} drive={drive} onCreated={created} />
          </div>
          {startingRun !== null && !runs.some((r) => r.id === startingRun) && (
            <p className="text-xs text-muted-foreground">The run is starting. It will appear in the run list shortly.</p>
          )}
          {board && <RunControlBar key={board.run.id} runId={board.run.id} control={board.control} current={board.current} upload={runs.find((r) => r.id === board.run.id)?.upload} failedUploads={board.archiveTotals.failed} onDone={onControlDone} />}
          {staleError && runs && (
            <p className="text-xs text-muted-foreground">last update failed: {staleError.message}</p>
          )}
          {!board && !boardPoll.error && <div className="text-sm text-muted-foreground">Loading…</div>}
          {!board && boardPoll.error && <ErrorBlock error={boardPoll.error} />}
          {board && (
            <>
              <CounterStrip board={board} />
              <Lanes board={board} />
            </>
          )}
        </>
      )}
    </div>
  );
}
