"use client";

// StopDialog — the warning before a stop. A fixed overlay, no dependency. Esc and "Keep running" close it;
// focus starts on "Keep running" (the safe choice) and the opener gets focus back on close.

import { useEffect, useId, useRef } from "react";
import { courseProgressText } from "@/lib/localflow/pipeline/format";
import type { CurrentCard, RunControl } from "@/lib/localflow/pipeline/types";
import type { ControlFailure } from "./RunControlBar";

export default function StopDialog({
  mode = "stop",
  control,
  current,
  busy,
  failure,
  onStop,
  onClose,
}: {
  mode?: "stop" | "pause";
  control: RunControl;
  current: CurrentCard[];
  busy: boolean;
  failure: ControlFailure | null;
  onStop: () => void; // confirms the action of `mode`
  onClose: () => void;
}) {
  const titleId = useId();
  const keepRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    openerRef.current = document.activeElement;
    keepRef.current?.focus();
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        {mode === "pause" ? (
          <>
            <h2 id={titleId} className="text-base font-semibold">Pause this run?</h2>
            <p className="break-words">The running courses will finish and no new course will start. This run cannot be resumed from the console: start it again from the terminal with the same folder name.</p>
          </>
        ) : (
          <>
            <h2 id={titleId} className="text-base font-semibold">Stop this run?</h2>
            <p className="break-words">The driver takes no new course, waits 30 seconds, then cuts off the courses still running. Finished holes and finished steps are kept.</p>
            {current.length === 0 ? (
              <p className="text-muted-foreground">No course is running right now.</p>
            ) : (
              <ul className="flex flex-col gap-0.5 text-xs">
                {current.map((c) => <li key={c.key} className="break-words">{courseProgressText(c)}</li>)}
              </ul>
            )}
            {control.resumable ? (
              <p className="break-words">You can start it again with Resume. Cut-off courses will read Paused.</p>
            ) : (
              <div className="flex flex-col gap-1 rounded border border-red-400 bg-red-50 p-2 text-red-700 dark:bg-red-950 dark:text-red-300">
                <strong>This run cannot be resumed from the console.</strong>
                {control.resumeBlocked && <span className="break-words">{control.resumeBlocked}</span>}
                <span className="break-words">Cut-off courses will read Stopped. You can still start the run again from the terminal.</span>
              </div>
            )}
          </>
        )}
        {failure && (
          <div role="alert" className="min-w-0 break-words rounded border border-red-400 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
            <div>{failure.error}</div>
            {failure.detail && <pre className="mt-1 max-w-full whitespace-pre-wrap break-words text-[11px]">{failure.detail}</pre>}
          </div>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={keepRef} type="button" onClick={onClose} className="rounded border border-border px-3 py-1">Keep running</button>
          <button type="button" disabled={busy} onClick={onStop} className={mode === "pause" ? "rounded border border-border px-3 py-1 disabled:opacity-60" : "rounded border border-red-600 bg-red-600 px-3 py-1 text-white disabled:opacity-60"}>
            {mode === "pause" ? (busy ? "Pausing…" : "Pause") : busy ? "Stopping…" : "Stop run"}
          </button>
        </div>
      </div>
    </div>
  );
}
