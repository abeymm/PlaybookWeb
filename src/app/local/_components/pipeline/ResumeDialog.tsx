"use client";

// ResumeDialog — the confirm before a Resume of a run that uploads (and maybe removes local files). Same look and focus rules as StopDialog:
// a fixed overlay, Esc and Cancel close it, focus starts on Cancel (the safe choice) and the opener gets focus back on close.

import { useEffect, useId, useRef } from "react";
import { ErrorBox } from "./StartDialog";
import type { ControlFailure } from "./RunControlBar";

export default function ResumeDialog({ title, confirm, lines, busy, failure, onResume, onClose }: { title: string; confirm: string; lines: string[]; busy: boolean; failure: ControlFailure | null; onResume: () => void; onClose: () => void }) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">{title}</h2>
        {lines.map((l) => <p key={l} className="break-words">{l}</p>)}
        {failure && <ErrorBox failure={failure} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" disabled={busy} onClick={onClose} className="rounded border border-border px-3 py-1 disabled:opacity-60">Cancel</button>
          <button type="button" disabled={busy} onClick={onResume} className="rounded border border-border px-3 py-1 disabled:opacity-60">{busy ? "Starting…" : confirm}</button>
        </div>
      </div>
    </div>
  );
}
