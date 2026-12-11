"use client";

// RunControlBar — phase chip, Stop and Resume buttons and the error of the last action. Stop asks first
// (StopDialog); Resume does not. A successful action refetches the board at once.

import { useEffect, useRef, useState } from "react";
import { Chip } from "@/app/admin/_components/ui";
import { controlFailure, phaseLabel, RESUME_FAST_MS, resumeButtonLabel, resumeLocked, resumeOffer } from "@/lib/localflow/pipeline/format";
import type { ControlAction, ControlRequest, ControlResponse, CurrentCard, RunControl } from "@/lib/localflow/pipeline/types";
import { STATUS_CLASS } from "./CompletedLane";
import StopDialog from "./StopDialog";

export interface ControlFailure {
  error: string;
  detail: string | null;
}

const PHASE_CLASS: Record<string, string> = {
  running: "border-sky-500 bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300",
  stopping: STATUS_CLASS.paused,
  paused: STATUS_CLASS.paused,
  stopped: STATUS_CLASS.stopped,
  finished: STATUS_CLASS.ok,
};

const BUTTON = "rounded border border-border px-2 py-0.5 text-xs disabled:opacity-60";

async function postControl(run: string, action: ControlAction): Promise<{ ok: true; body: ControlResponse } | { ok: false; failure: ControlFailure }> {
  try {
    const req: ControlRequest = { run, action };
    const r = await fetch("/local/api/pipeline/control", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    const body: unknown = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, failure: controlFailure(r.status, body) };
    return { ok: true, body: body as ControlResponse };
  } catch (e) {
    return { ok: false, failure: { error: e instanceof Error ? e.message : "The request failed.", detail: null } };
  }
}

export default function RunControlBar({
  runId,
  control,
  current,
  onDone,
}: {
  runId: string;
  control: RunControl;
  current: CurrentCard[];
  onDone: (action: ControlAction, runId: string) => void;
}) {
  const [busy, setBusy] = useState<ControlAction | null>(null);
  const [failure, setFailure] = useState<ControlFailure | null>(null);
  const [asking, setAsking] = useState(false);
  const [lock, setLock] = useState<{ note: string | null; phase: RunControl["phase"] } | null>(null);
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
    const result = await postControl(runId, action);
    inFlight.current = false;
    setBusy(null);
    if (!result.ok) return setFailure(result.failure);
    setAsking(false);
    setLock({ note: result.body.note ?? null, phase: control.phase });
    onDone(action, runId);
  };

  const locked = resumeLocked(lock !== null && lock.phase === control.phase, control.phase);
  const shownNote = lock && lock.phase === control.phase ? lock.note : null;
  const offer = resumeOffer(control);
  const label = phaseLabel(control.phase);
  const note = control.phase === "stopped" ? control.resumeBlocked : control.phase === "running" ? control.stopBlocked : null;
  return (
    <div className="flex min-w-0 max-w-full flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {label && <Chip className={PHASE_CLASS[control.phase]}>{label}</Chip>}
        {control.phase === "stopping" && <span className="text-xs text-muted-foreground">ends within about 40 seconds</span>}
        {control.canStop && (
          <button type="button" disabled={busy !== null} onClick={() => { setFailure(null); setAsking(true); }} className={`${BUTTON} border-red-400 text-red-700 dark:text-red-300`}>Stop</button>
        )}
        {offer.show && (
          <button type="button" disabled={busy !== null || locked} onClick={() => void send("resume")} className={BUTTON}>
            {busy === "resume" || locked ? "Starting…" : resumeButtonLabel(control)}
          </button>
        )}
      </div>
      {note && <p className="max-w-full break-words text-xs text-muted-foreground">{note}</p>}
      {offer.wait && <p className="min-w-0 max-w-full break-words text-xs text-amber-700 dark:text-amber-300">{offer.wait}</p>}
      {shownNote && <p className="max-w-full break-words text-xs text-muted-foreground">{shownNote}</p>}
      {failure && !asking && (
        <div role="alert" className="min-w-0 max-w-full break-words rounded border border-red-400 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1">{failure.error}</span>
            <button type="button" onClick={() => setFailure(null)} className="shrink-0 underline">Dismiss</button>
          </div>
          {failure.detail && <pre className="mt-1 max-w-full whitespace-pre-wrap break-words text-[11px]">{failure.detail}</pre>}
        </div>
      )}
      {asking && (
        <StopDialog control={control} current={current} busy={busy === "stop"} failure={failure} onStop={() => void send("stop")} onClose={() => { setAsking(false); setFailure(null); }} />
      )}
    </div>
  );
}
