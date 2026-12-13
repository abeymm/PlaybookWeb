"use client";

// StartDialog — "Run the list": asks the console for a plan (a preview of what a start would run), shows it in plain
// sentences, and starts only with the hash of that plan. Same look and focus rules as StopDialog: a fixed overlay,
// Esc and Cancel close it, focus starts on Cancel and returns to the opener on close.

import { useEffect, useId, useRef, useState } from "react";
import { nothingText, SETTINGS_NOTE, planSummary, startLabel } from "@/lib/localflow/pipeline/planText";
import type { PlanCourse, PlanResponse } from "@/lib/localflow/pipeline/types";
import { postControlBody } from "./controlApi";
import type { ControlFailure } from "./RunControlBar";

const CHIP: Record<string, string> = {
  failed: "border-red-400 text-red-700 dark:text-red-300",
  "cut-off": "border-amber-500 text-amber-700 dark:text-amber-300",
};

function CourseRow({ c }: { c: PlanCourse }) {
  return (
    <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 break-words">
      <span className={c.name === null ? "text-muted-foreground" : ""}>{c.name ?? "Name not known"}</span>
      {c.place && <span className="text-muted-foreground">{c.place}</span>}
      {c.last !== "new" && <span className={`rounded border px-1 text-[10px] ${CHIP[c.last]}`}>{c.last === "failed" ? "failed before" : "cut off"}</span>}
    </li>
  );
}

export function ErrorBox({ failure }: { failure: ControlFailure }) {
  return (
    <div role="alert" className="min-w-0 break-words rounded border border-red-400 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
      <div>{failure.error}</div>
      {failure.detail && <pre className="mt-1 max-w-full whitespace-pre-wrap break-words text-[11px]">{failure.detail}</pre>}
    </div>
  );
}

export default function StartDialog({ runId, onStarted, onClose }: { runId: string; onStarted: (note: string | null) => void; onClose: () => void }) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [failure, setFailure] = useState<ControlFailure | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    closeRef.current = onClose;
  });

  const asked = useRef(-1);
  useEffect(() => {
    if (asked.current === attempt) return; // strict mode runs effects twice in dev: one request per open and per retry
    asked.current = attempt;
    void postControlBody({ run: runId, action: "plan" }).then((r) => {
      setLoading(false);
      if (r.ok) setPlan(r.body as PlanResponse);
      else setFailure(r.failure);
    });
  }, [runId, attempt]);

  useEffect(() => {
    openerRef.current = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab") return;
      const items = dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled)");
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

  const retry = () => {
    setFailure(null);
    setLoading(true);
    setAttempt((n) => n + 1);
  };

  const start = async () => {
    if (!plan || starting) return;
    setStarting(true);
    setFailure(null);
    const r = await postControlBody({ run: runId, action: "start", sha: plan.sha, startedAt: plan.startedAt, token: plan.token ?? "" });
    setStarting(false);
    if (!r.ok) return setFailure(r.failure);
    onStarted((r.body as { note?: string | null }).note ?? null);
  };

  const more = plan ? plan.toRun - plan.shown.length : 0;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">Run the list</h2>
        {loading && <p className="text-muted-foreground">Reading the list…</p>}
        {plan && (
          <>
            <ul className="flex flex-col gap-0.5">{planSummary(plan).map((l) => <li key={l} className="break-words">{l}</li>)}</ul>
            <p className="text-xs text-muted-foreground">{SETTINGS_NOTE}</p>
            {plan.toRun === 0 && <p className="break-words">{nothingText(plan)}</p>}
            {plan.shown.length > 0 && (
              <ul className="flex max-h-64 flex-col gap-0.5 overflow-y-auto text-xs">
                {plan.shown.map((c) => <CourseRow key={c.key} c={c} />)}
                {more > 0 && <li className="text-muted-foreground">and {more} more</li>}
              </ul>
            )}
          </>
        )}
        {failure && <ErrorBox failure={failure} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" onClick={onClose} className="rounded border border-border px-3 py-1">Cancel</button>
          {failure && plan === null && <button type="button" onClick={retry} className="rounded border border-border px-3 py-1">Try again</button>}
          {plan && plan.toRun > 0 && (
            <button type="button" disabled={starting} onClick={() => void start()} className="rounded border border-border px-3 py-1 disabled:opacity-60">
              {starting ? "Starting…" : startLabel(plan.toRun)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
