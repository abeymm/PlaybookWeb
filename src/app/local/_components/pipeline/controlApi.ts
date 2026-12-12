// controlApi.ts — the one POST helper of the control and work list routes, shared by the control bar and the dialogs.

import { controlFailure } from "@/lib/localflow/pipeline/format";
import type { ControlRequest, NewRunRequest, WorklistRequest } from "@/lib/localflow/pipeline/types";
import type { ControlFailure } from "./RunControlBar";

type Posted = { ok: true; body: unknown } | { ok: false; failure: ControlFailure };

export const postControlBody = (req: ControlRequest): Promise<Posted> => postTo("/local/api/pipeline/control", req);
export const postWorklistBody = (req: WorklistRequest): Promise<Posted> => postTo("/local/api/pipeline/worklist", req);

export const postNewRunBody = (req: NewRunRequest): Promise<Posted> => postTo("/local/api/pipeline/newrun", req);

async function postTo(url: string, req: ControlRequest | WorklistRequest | NewRunRequest): Promise<Posted> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    const body: unknown = await r.json().catch(() => null);
    return r.ok ? { ok: true, body } : { ok: false, failure: controlFailure(r.status, body) };
  } catch (e) {
    return { ok: false, failure: { error: e instanceof Error ? e.message : "The request failed.", detail: null } };
  }
}
