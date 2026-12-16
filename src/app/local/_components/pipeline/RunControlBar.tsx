"use client";

// RunControlBar — phase chip, Pause, Stop and Resume buttons and the error of the last action. Stop asks first
// (StopDialog); Resume asks first only for a run that uploads (ResumeDialog). A successful action refetches the board at once.

import { useEffect, useRef, useState } from "react";
import { Chip } from "@/app/admin/_components/ui";
import { controlButtons, pausingText, phaseLabel, RESUME_FAST_MS, startBlockLine, resumeButtonLabel, resumeDialogLabels, resumeLocked, resumeOffer, resumeRequest } from "@/lib/localflow/pipeline/format";
import type { ControlAction, ControlRequest, ControlResponse, CurrentCard, RunControl } from "@/lib/localflow/pipeline/types";
import { STATUS_CLASS } from "./CompletedLane";
import { runUploadSentence } from "@/lib/localflow/pipeline/archiveText";
import { resumeConfirmLines } from "@/lib/localflow/pipeline/newRunText";
import { postControlBody } from "./controlApi";
import AddDialog from "./AddDialog";
import ResumeDialog from "./ResumeDialog";
import StartDialog from "./StartDialog";
import StopDialog from "./StopDialog";

export interface ControlFailure {
  error: string;
  detail: string | null;
}

const PHASE_CLASS: Record<string, string> = {
  running: "border-sky-500 bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  pausing: STATUS_CLASS.paused,
  stopping: STATUS_CLASS.paused,
  paused: STATUS_CLASS.paused,
  stopped: STATUS_CLASS.stopped,
  finished: STATUS_CLASS.ok,
};

const BUTTON = "rounded border border-border px-2 py-0.5 text-xs disabled:opacity-60";

async function postControl(req: ControlRequest): Promise<{ ok: true; body: ControlResponse } | { ok: false; failure: ControlFailure }> {
  const r = await postControlBody(req);
  return r.ok ? { ok: true, body: r.body as ControlResponse } : r;
}

export default function RunControlBar({
  runId,
  control,
  current,
  upload,
  failedUploads = 0,
  onDone,
}: {
  runId: string;
  control: RunControl;
  current: CurrentCard[];
  /** What the run's recorded start says about upload (the runs answer); undefined while unknown. */
  upload?: { on: boolean; removeLocal: boolean; drive?: boolean };
  /** Courses of the run whose upload failed (the board's totals); the resume confirm says they are retried without their steps. */
  failedUploads?: number;
  onDone: (action: ControlAction, runId: string) => void;
}) {
  const [busy, setBusy] = useState<ControlAction | null>(null);
  const [failure, setFailure] = useState<ControlFailure | null>(null);
  const [asking, setAsking] = useState<"stop" | "pause" | null>(null);
  const [planning, setPlanning] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirmingResume, setConfirmingResume] = useState(false);
  const [lock, setLock] = useState<{ action: ControlAction; note: string | null; phase: RunControl["phase"] } | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (!lock) return;
    const t = setTimeout(() => setLock(null), RESUME_FAST_MS);
    return () => clearTimeout(t);
  }, [lock]);

  const send = async (action: ControlAction) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(action);
    setFailure(null);
    const req = action === "resume" ? resumeRequest(runId, upload) : { run: runId, action } satisfies ControlRequest;
    if (req === null) {
      inFlight.current = false;
      setBusy(null);
      return;
    }
    const result = await postControl(req);
    inFlight.current = false;
    setBusy(null);
    if (!result.ok) return setFailure(result.failure);
    setAsking(null);
    setConfirmingResume(false);
    setLock({ action, note: result.body.note ?? null, phase: control.phase });
    onDone(action, runId);
  };

  const sameLock = lock !== null && lock.phase === control.phase;
  const locked = resumeLocked(sameLock && (lock.action === "resume" || lock.action === "start"), control.phase);
  const canRunList = control.startBlocked === null && control.phase !== "running" && control.phase !== "pausing";
  const canAdd = control.addBlocked === null;
  const pauseLocked = sameLock && lock.action === "pause";
  const buttons = controlButtons(control);
  const shownNote = lock && lock.phase === control.phase ? lock.note : null;
  const offer = resumeOffer(control);
  const resumeLines = resumeConfirmLines(upload, failedUploads);
  const uploadNote = runUploadSentence(upload);
  const pauseNote = control.pauseBlocked;
  const label = phaseLabel(control.phase);
  const blockLine = startBlockLine(control, control.phase === "stopped" ? control.resumeBlocked : null);
  const note = control.phase === "stopped" ? control.resumeBlocked : control.phase === "running" ? control.stopBlocked : null;
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {label && <Chip className={PHASE_CLASS[control.phase]}>{label}</Chip>}
        {control.phase === "stopping" && <span className="text-xs text-muted-foreground">ends within about 40 seconds</span>}
        {control.phase === "pausing" && <span className="min-w-0 break-words text-xs text-muted-foreground">{pausingText(current.length)}</span>}
        {buttons.pause && (
          <button type="button" disabled={busy !== null || pauseLocked} onClick={() => { setFailure(null); if (buttons.pauseAsksFirst) setAsking("pause"); else void send("pause"); }} className={BUTTON}>
            {busy === "pause" || pauseLocked ? "Pausing…" : "Pause"}
          </button>
        )}
        {buttons.stop && (
          <button type="button" disabled={busy !== null} onClick={() => { setFailure(null); setAsking("stop"); }} className={`${BUTTON} border-red-400 text-red-700 dark:text-red-300`}>Stop</button>
        )}
        {offer.show && (
          <button type="button" disabled={busy !== null || locked || upload === undefined} onClick={() => { setFailure(null); if (resumeLines.length > 0) setConfirmingResume(true); else void send("resume"); }} className={BUTTON}>
            {busy === "resume" || locked ? "Starting…" : resumeButtonLabel(control)}
          </button>
        )}
        {canRunList && (
          <button type="button" disabled={busy !== null || locked} onClick={() => { setFailure(null); setPlanning(true); }} className={BUTTON}>Run the list…</button>
        )}
        {canAdd && (
          <button type="button" disabled={busy !== null} onClick={() => { setFailure(null); setAdding(true); }} className={BUTTON}>Add courses…</button>
        )}
      </div>
      {uploadNote && <p className="max-w-full break-words text-xs text-muted-foreground">{uploadNote}</p>}
      {note && <p className="max-w-full break-words text-xs text-muted-foreground">{note}</p>}
      {blockLine && <p className="max-w-full break-words text-xs text-amber-700 dark:text-amber-300">{blockLine}</p>}
      {control.endNote && !blockLine && <p className="max-w-full break-words text-xs text-amber-700 dark:text-amber-300">{control.endNote}</p>}
      {pauseNote && <p className="min-w-0 max-w-full break-words text-xs text-muted-foreground">{pauseNote}</p>}
      {offer.wait && <p className="min-w-0 max-w-full break-words text-xs text-amber-700 dark:text-amber-300">{offer.wait}</p>}
      {shownNote && <p className="max-w-full break-words text-xs text-muted-foreground">{shownNote}</p>}
      {failure && asking === null && !confirmingResume && (
        <div role="alert" className="min-w-0 max-w-full break-words rounded border border-red-400 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">{failure.error}</span>
            <button type="button" onClick={() => setFailure(null)} className="shrink-0 underline">Dismiss</button>
          </div>
          {failure.detail && <pre className="mt-1 max-w-full whitespace-pre-wrap break-words text-[11px]">{failure.detail}</pre>}
        </div>
      )}
      {planning && (
        <StartDialog
          runId={runId}
          onClose={() => setPlanning(false)}
          onStarted={(n) => { setPlanning(false); setLock({ action: "start", note: n, phase: control.phase }); onDone("start", runId); }}
        />
      )}
      {adding && <AddDialog runId={runId} onClose={() => setAdding(false)} onAdded={() => onDone("plan", runId) /* "plan" only refetches the board */} />}
      {confirmingResume && (
        <ResumeDialog {...resumeDialogLabels(control)} lines={resumeLines} busy={busy === "resume"} failure={failure} onResume={() => void send("resume")} onClose={() => { setConfirmingResume(false); setFailure(null); }} />
      )}
      {asking !== null && (
        <StopDialog mode={asking} control={control} current={current} busy={busy === asking} failure={failure} onStop={() => void send(asking)} onClose={() => { setAsking(null); setFailure(null); }} />
      )}
    </div>
  );
}
