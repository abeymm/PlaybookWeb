"use client";

// RerunDialog — "Run again…" on the course page: pick the step to start from, Check (the driver's preview of that), then Run again.
// Same look and focus rules as StartDialog. The words live in rerunText.ts; the server answers with fixed sentences only.

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { courseLine, PENDING_NOTE, RERUN_INTRO, RERUN_STARTED, rerunUploadLine, stepsLine } from "@/lib/localflow/pipeline/rerunText";
import type { PlanResponse } from "@/lib/localflow/pipeline/types";
import { postControlBody } from "./controlApi";
import type { ControlFailure } from "./RunControlBar";
import { ErrorBox } from "./StartDialog";

interface Props {
  runId: string;
  courseKey: string;
  courseName: string | null;
  /** The steps the run may start again from (CourseDetailResponse.rerun.stages), never empty. */
  stages: string[];
  onClose: () => void;
}

export default function RerunDialog({ runId, courseKey, courseName, stages, onClose }: Props) {
  const titleId = useId();
  const selectId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const [from, setFrom] = useState(stages[0] ?? "");
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [failure, setFailure] = useState<ControlFailure | null>(null);
  const [busy, setBusy] = useState<"check" | "start" | null>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    openerRef.current = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab") return;
      const items = dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), select:not(:disabled), a[href]");
      if (!items || items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, []);

  const choose = (step: string) => {
    setFrom(step);
    setPlan(null); // a check belongs to the step it was made for
    setFailure(null);
  };

  const check = async () => {
    if (busy !== null) return;
    setBusy("check");
    setFailure(null);
    setPlan(null);
    const r = await postControlBody({ run: runId, action: "rerunPlan", keys: [courseKey], from });
    setBusy(null);
    if (r.ok) setPlan(r.body as PlanResponse);
    else setFailure(r.failure);
  };

  const start = async () => {
    if (!plan || busy !== null) return;
    setBusy("start");
    setFailure(null);
    const r = await postControlBody({ run: runId, action: "rerun", keys: [courseKey], from, token: plan.token ?? "" });
    setBusy(null);
    if (r.ok) setStarted(true);
    else setFailure(r.failure);
  };

  const steps = plan ? stepsLine(plan) : null;
  const uploadLine = plan ? rerunUploadLine(plan.upload) : null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">Run again</h2>
        {started ? (
          <>
            <p>{RERUN_STARTED}</p>
            <Link href={`/local/pipeline?run=${encodeURIComponent(runId)}`} className="self-start text-sm underline">Open the run board</Link>
          </>
        ) : (
          <>
            <p className="break-words">{RERUN_INTRO}</p>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={selectId} className="text-xs text-muted-foreground">Start from</label>
              <select id={selectId} value={from} disabled={busy !== null} onChange={(e) => choose(e.target.value)} className="rounded border border-border bg-background px-2 py-1">
                {stages.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <p className="text-xs text-muted-foreground">{PENDING_NOTE}</p>
            </div>
            {plan && (
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="break-words font-medium">{courseLine(plan, courseName)}</div>
                {steps && <div className="break-words">{steps}</div>}
                {uploadLine && <div className="break-words">{uploadLine}</div>}
              </div>
            )}
            {failure && <ErrorBox failure={failure} />}
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onClose} className="rounded border border-border px-3 py-1">{started ? "Close" : "Cancel"}</button>
          {!started && !plan && (
            <button type="button" disabled={busy !== null || from === ""} onClick={() => void check()} className="rounded border border-border px-3 py-1 disabled:opacity-60">
              {busy === "check" ? "Checking…" : "Check"}
            </button>
          )}
          {!started && plan && steps && (
            <button type="button" disabled={busy !== null} onClick={() => void start()} className="rounded border border-border px-3 py-1 disabled:opacity-60">
              {busy === "start" ? "Starting…" : "Run again"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
