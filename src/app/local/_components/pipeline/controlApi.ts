// controlApi.ts — the one POST to the control route, shared by the control bar and the start dialog.

import { controlFailure } from "@/lib/localflow/pipeline/format";
import type { ControlRequest } from "@/lib/localflow/pipeline/types";
import type { ControlFailure } from "./RunControlBar";

export async function postControlBody(req: ControlRequest): Promise<{ ok: true; body: unknown } | { ok: false; failure: ControlFailure }> {
  try {
    const r = await fetch("/local/api/pipeline/control", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req) });
    const body: unknown = await r.json().catch(() => null);
    return r.ok ? { ok: true, body } : { ok: false, failure: controlFailure(r.status, body) };
  } catch (e) {
    return { ok: false, failure: { error: e instanceof Error ? e.message : "The request failed.", detail: null } };
  }
}
