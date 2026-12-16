"use client";

// NewRunDialog — "New run": copy the settings of an existing run under a new name. "Check" asks the console what would be made
// (nothing is written); "Create run" makes it only with the token of that check. Editing any field clears the check.
// Same look and focus rules as StartDialog: a fixed overlay, Esc and Cancel close it (not while busy), focus returns to the opener.

import { useEffect, useId, useRef, useState } from "react";
import { chooseDest, defaultTemplate, DRIVE_COPY_HINT, DRIVE_HINT, DRIVE_LABEL, DRIVE_NOTE, driveBoxDisabled, folderPrefill, NO_TEMPLATE_TEXT, planLines, REMOVE_LABEL, REMOVE_WARNING, showDriveCopyHint, UPLOAD_LABEL, UPLOAD_NOT_SET_UP, type DestChoice } from "@/lib/localflow/pipeline/newRunText";
import type { NewRunPlan, RunListEntry } from "@/lib/localflow/pipeline/types";
import { postNewRunBody } from "./controlApi";
import type { ControlFailure } from "./RunControlBar";
import { ErrorBox } from "./StartDialog";

const FIELD = "min-w-0 rounded border border-border bg-card px-2 py-1 text-sm";

/** What the runs answer says about the drive: ready, and why not (never the folder). */
export interface DriveFact {
  ready: boolean;
  reason: "unset" | "missing" | "invalid" | null;
}

/** The boxes a template's recorded start begins with; a box the console cannot do (upload or drive not ready) starts off. */
function destOf(run: RunListEntry | undefined, uploadReady: boolean, driveReady: boolean): DestChoice {
  const drive = driveReady && run?.upload.drive === true;
  const upload = uploadReady && run?.upload.on === true && run.upload.drive !== true;
  return { upload, removeLocal: upload && run?.upload.removeLocal === true, drive };
}

export default function NewRunDialog({ runs, openRun, uploadReady, drive, onCreated, onClose }: { runs: RunListEntry[]; openRun: string | null; uploadReady: boolean; drive: DriveFact; onCreated: (id: string) => void; onClose: () => void }) {
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const creatingRef = useRef(false);
  const first = defaultTemplate(runs, openRun);
  const firstRun = runs.find((r) => r.id === first);
  const [template, setTemplate] = useState(first ?? "");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState(first === null ? "" : folderPrefill(first));
  const [workers, setWorkers] = useState(String(firstRun?.workers ?? 1));
  const [dest, setDest] = useState<DestChoice>(destOf(firstRun, uploadReady, drive.ready));
  const [plan, setPlan] = useState<NewRunPlan | null>(null);
  const [failure, setFailure] = useState<ControlFailure | null>(null);
  const [busy, setBusy] = useState<"check" | "create" | null>(null);
  useEffect(() => {
    closeRef.current = onClose;
    creatingRef.current = busy === "create";
  });

  useEffect(() => {
    openerRef.current = document.activeElement;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return creatingRef.current ? undefined : closeRef.current();
      if (e.key !== "Tab") return;
      const items = dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select");
      if (!items || items.length === 0) return;
      const firstItem = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === firstItem || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        firstItem.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, []);

  const changed = (set: (v: string) => void) => (e: { target: { value: string } }) => {
    set(e.target.value);
    setPlan(null);
    setFailure(null);
  };
  const pickTemplate = (id: string) => {
    setTemplate(id);
    setFolder(folderPrefill(id));
    const run = runs.find((r) => r.id === id);
    setWorkers(String(run?.workers ?? 1));
    setDest(destOf(run, uploadReady, drive.ready));
    setPlan(null);
    setFailure(null);
  };

  const toggle = (box: "upload" | "removeLocal" | "drive", on: boolean) => {
    setDest(chooseDest(dest, box, on));
    setPlan(null);
    setFailure(null);
  };

  const ask = async (action: "plan" | "create") => {
    if (busy) return;
    if (!/^\d{1,3}$/.test(workers)) return setFailure({ error: "Workers must be a whole number.", detail: null });
    if (action === "create" && !plan) return;
    setBusy(action === "plan" ? "check" : "create");
    setFailure(null);
    const body = { template, name, folder, workers: Number(workers), ...dest };
    const r = await postNewRunBody(action === "plan" ? { action, ...body } : { action, ...body, token: (plan as NewRunPlan).token });
    setBusy(null);
    if (!r.ok) {
      setFailure(r.failure);
      if (action === "create") setPlan(null);
      return;
    }
    if (action === "plan") return setPlan(r.body as NewRunPlan);
    onCreated((r.body as { run: string }).run);
  };

  const usable = runs.filter((r) => r.canCopy);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">New run</h2>
        {usable.length === 0 ? (
          <p className="break-words">{NO_TEMPLATE_TEXT}</p>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Copy settings from</span>
              <select value={template} onChange={(e) => pickTemplate(e.target.value)} className={FIELD}>
                {usable.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Name</span>
              <input value={name} onChange={changed(setName)} maxLength={64} autoComplete="off" spellCheck={false} className={FIELD} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Folder</span>
              <input value={folder} onChange={changed(setFolder)} maxLength={64} autoComplete="off" spellCheck={false} className={FIELD} />
              <span className="text-xs text-muted-foreground">Runs are grouped by folder</span>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-muted-foreground">Workers</span>
              <input value={workers} onChange={changed(setWorkers)} inputMode="numeric" maxLength={3} autoComplete="off" className={`${FIELD} w-24`} />
            </label>
            <div className="flex flex-col gap-1">
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={dest.upload} disabled={!uploadReady || dest.drive || busy !== null} onChange={(e) => toggle("upload", e.target.checked)} className="mt-1" />
                <span>{UPLOAD_LABEL}</span>
              </label>
              <label className="flex items-start gap-2 pl-6">
                <input type="checkbox" checked={dest.removeLocal} disabled={!uploadReady || !dest.upload || busy !== null} onChange={(e) => toggle("removeLocal", e.target.checked)} className="mt-1" />
                <span>{REMOVE_LABEL}</span>
              </label>
              {dest.removeLocal && <p className="pl-6 text-xs text-amber-700 dark:text-amber-300">{REMOVE_WARNING}</p>}
              {!uploadReady && <p className="text-xs text-muted-foreground">{UPLOAD_NOT_SET_UP}</p>}
              <label className="flex items-start gap-2">
                <input type="checkbox" checked={dest.drive} disabled={driveBoxDisabled(dest, drive.ready, busy !== null)} onChange={(e) => toggle("drive", e.target.checked)} className="mt-1" />
                <span>{DRIVE_LABEL}</span>
              </label>
              {dest.drive && <p className="pl-6 text-xs text-muted-foreground">{DRIVE_NOTE}</p>}
              {!drive.ready && drive.reason !== null && <p className="text-xs text-muted-foreground">{DRIVE_HINT[drive.reason]}</p>}
              {showDriveCopyHint(runs.find((r) => r.id === template)?.upload.drive === true, drive.ready) && <p className="text-xs text-muted-foreground">{DRIVE_COPY_HINT}</p>}
            </div>
            {plan && <ul className="flex flex-col gap-0.5 break-words">{planLines(plan).map((l) => <li key={l}>{l}</li>)}</ul>}
          </>
        )}
        {failure && <ErrorBox failure={failure} />}
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={cancelRef} type="button" disabled={busy === "create"} onClick={onClose} className="rounded border border-border px-3 py-1 disabled:opacity-60">Cancel</button>
          {usable.length > 0 && !plan && (
            <button type="button" disabled={busy !== null || name === ""} onClick={() => void ask("plan")} className="rounded border border-border px-3 py-1 disabled:opacity-60">
              {busy === "check" ? "Checking…" : "Check"}
            </button>
          )}
          {plan && (
            <button type="button" disabled={busy !== null} onClick={() => void ask("create")} className="rounded border border-border px-3 py-1 disabled:opacity-60">
              {busy === "create" ? "Creating…" : "Create run"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
