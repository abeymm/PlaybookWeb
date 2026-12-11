"use client";

// PipelineBoard — /local/pipeline: a run board with Stop and Resume. Runs list every 5 s; the board every 2 s while
// a run is live (else 10 s). Both keep the last good data when a poll fails.

import { useCallback, useEffect, useRef } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/app/admin/_components/states";
import { fastUntilFor, pickDefaultRun, pollMs, RESUME_FAST_MS } from "@/lib/localflow/pipeline/format";
import type { BoardResponse, ControlAction, RunsResponse } from "@/lib/localflow/pipeline/types";
import CompletedLane from "./CompletedLane";
import CounterStrip from "./CounterStrip";
import CurrentLane from "./CurrentLane";
import PendingLane from "./PendingLane";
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
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-3">
      <div className="order-3 min-w-0 xl:order-1"><PendingLane items={board.pending} /></div>
      <div className="order-1 min-w-0 xl:order-2"><CurrentLane cards={board.current} runId={board.run.id} pollStamp={board.generatedAt} /></div>
      <div className="order-2 min-w-0 xl:order-3">
        <CompletedLane items={board.completed} runId={board.run.id} linkable={board.run.reviewLinkable} resumable={board.control.resumable} />
      </div>
    </div>
  );
}

export default function PipelineBoard() {
  const router = useRouter();
  const params = useSearchParams();
  const runsPoll = usePolling<RunsResponse>("/local/api/pipeline/runs", RUNS_POLL_MS);
  const runs = runsPoll.data?.runs ?? null;
  const selected = runs ? pickDefaultRun(runs, params.get("run")) : null;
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
      {runs && runs.length > 0 && (
        <>
          <RunPicker runs={runs} selected={selected} run={board?.run ?? null} onSelect={select} />
          {board && <RunControlBar key={board.run.id} runId={board.run.id} control={board.control} current={board.current} onDone={onControlDone} />}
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
