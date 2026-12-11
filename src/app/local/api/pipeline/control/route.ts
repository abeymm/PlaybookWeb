import { NextResponse } from "next/server";
import { requestPause, requestStop, resumeRun, type ControlOutcome } from "@/lib/localflow/pipeline/controlServer";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { listRuns } from "@/lib/localflow/pipeline/server";
import type { ControlAction, ControlError, ControlResponse } from "@/lib/localflow/pipeline/types";
import { writeGate } from "../../_shared";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 1024;
const bad = (error: string, status: number): NextResponse => NextResponse.json({ error, detail: null } satisfies ControlError, { status });

/** The body text, read in chunks and stopped once it is over the limit (null then); a lying content-length cannot get past this. */
async function readCapped(req: Request): Promise<string | null> {
  const reader = req.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The two fields the route reads from the body; null for anything else. Other fields are never looked at. */
async function readBody(req: Request): Promise<{ run: string; action: ControlAction } | null> {
  const text = await readCapped(req);
  if (text === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { run, action } = v as Record<string, unknown>;
  return isValidRunId(run) && (action === "stop" || action === "pause" || action === "resume") ? { run, action } : null;
}

function answer(action: ControlAction, out: ControlOutcome): NextResponse {
  if (out.ok) return NextResponse.json({ ok: true, action, phase: out.phase, note: out.note } satisfies ControlResponse);
  return NextResponse.json({ error: out.error, detail: out.detail } satisfies ControlError, { status: out.status });
}

/** POST /local/api/pipeline/control {run, action: "stop" | "pause" | "resume"} → 200 ControlResponse; 400 bad body, 413 body over 1 KB, 404 run not listed, 409 refused, 500 start failed. */
export async function POST(req: Request) {
  const blocked = writeGate(req);
  if (blocked) return blocked;
  const r = runsRootOr503();
  if ("response" in r) return r.response;
  const length = req.headers.get("content-length");
  if (length === null || !/^\d{1,9}$/.test(length)) return bad("content-length is required", 400);
  if (Number(length) > MAX_BODY_BYTES) return bad("request body too large", 413);
  const body = await readBody(req);
  if (body === null) return bad("invalid request body", 400);
  if (!listRuns(r.root).some((x) => x.id === body.run)) return bad("no such run", 404);
  const out = body.action === "stop" ? requestStop(r.root, body.run) : body.action === "pause" ? requestPause(r.root, body.run) : await resumeRun(r.root, body.run);
  return answer(body.action, out);
}
