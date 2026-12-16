import { NextResponse } from "next/server";
import { isValidCourseKey } from "@/lib/localflow/config";
import { planRun, requestPause, requestStop, rerunPlan, rerunStart, resumeRun, startRun, type ControlOutcome } from "@/lib/localflow/pipeline/controlServer";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { listRuns } from "@/lib/localflow/pipeline/server";
import type { ControlAction, ControlError, ControlResponse } from "@/lib/localflow/pipeline/types";
import { writeGate } from "../../_shared";
import { bad, MAX_BODY_BYTES, readCapped } from "../_body";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACTIONS = new Set(["stop", "pause", "resume", "plan", "start", "rerunPlan", "rerun"]);
const STEP = /^[a-z]{1,20}$/;
const MAX_KEYS = 10;
const MAX_KEY_CHARS = 64;
const SHA = /^[0-9a-f]{64}$/;
const STARTED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/;

type Body = { run: string; action: ControlAction; sha?: string; startedAt?: string; keys?: string[]; from?: string; token?: string; upload?: { on: boolean; removeLocal: boolean; drive?: boolean } };

/** The "run again" actions take exactly these fields and no others; null for any other shape. */
function readRerun(v: Record<string, unknown>, run: string, action: "rerunPlan" | "rerun"): Body | null {
  const wanted = action === "rerun" ? ["action", "from", "keys", "run", "token"] : ["action", "from", "keys", "run"];
  if (Object.keys(v).sort().join() !== wanted.join()) return null;
  const { keys, from, token } = v;
  const goodKeys = Array.isArray(keys) && keys.length >= 1 && keys.length <= MAX_KEYS
    && keys.every((k) => typeof k === "string" && k.length <= MAX_KEY_CHARS && isValidCourseKey(k));
  if (!goodKeys || typeof from !== "string" || !STEP.test(from)) return null;
  if (action === "rerunPlan") return { run, action, keys: keys as string[], from };
  return typeof token === "string" && SHA.test(token) ? { run, action, keys: keys as string[], from, token } : null;
}

/** The `upload` field of a resume body: exactly `{on, removeLocal}` (booleans), plus `drive` (boolean) for a drive run; absent is allowed (the server decides), anything else is a bad body. */
function readResume(v: Record<string, unknown>, run: string): Body | null {
  if (Object.hasOwn(v, "sha") || Object.hasOwn(v, "startedAt") || Object.hasOwn(v, "token")) return null;
  if (!Object.hasOwn(v, "upload")) return { run, action: "resume" };
  const u = v.upload as Record<string, unknown> | null;
  const keys = typeof u === "object" && u !== null && !Array.isArray(u) ? Object.keys(u).sort().join() : "";
  const good = u !== null && (keys === "on,removeLocal" || (keys === "drive,on,removeLocal" && typeof u.drive === "boolean")) && typeof u.on === "boolean" && typeof u.removeLocal === "boolean";
  return good ? { run, action: "resume", upload: { on: u.on as boolean, removeLocal: u.removeLocal as boolean, ...(u.drive === true ? { drive: true } : {}) } } : null;
}

/** The fields the route reads from the body (`sha` only with "start", and then required); null for anything else. Other fields are never looked at,
 *  except for the "run again" actions, which refuse any field beyond their own. */
async function readBody(req: Request): Promise<Body | null> {
  const text = await readCapped(req);
  if (text === null) return null;
  let v: unknown;
  try {
    v = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { run, action, sha, startedAt } = v as Record<string, unknown>;
  if (!isValidRunId(run) || typeof action !== "string" || !ACTIONS.has(action)) return null;
  if (action === "rerunPlan" || action === "rerun") return readRerun(v as Record<string, unknown>, run, action);
  if (action === "resume") return readResume(v as Record<string, unknown>, run);
  if (action !== "start") return Object.hasOwn(v, "sha") || Object.hasOwn(v, "startedAt") || Object.hasOwn(v, "token") ? null : { run, action: action as ControlAction };
  const goodAt = typeof startedAt === "string" && startedAt.length <= 40 && STARTED_AT.test(startedAt);
  const { token } = v as Record<string, unknown>;
  return typeof sha === "string" && SHA.test(sha) && goodAt && typeof token === "string" && SHA.test(token) ? { run, action, sha, startedAt, token } : null;
}

function answer(action: ControlAction, out: ControlOutcome): NextResponse {
  if (out.ok) return NextResponse.json({ ok: true, action, phase: out.phase, note: out.note } satisfies ControlResponse);
  return NextResponse.json({ error: out.error, detail: out.detail } satisfies ControlError, { status: out.status });
}

/** POST /local/api/pipeline/control {run, action: "stop" | "pause" | "resume" | "plan" | "start" | "rerunPlan" | "rerun", sha + startedAt + token (start only, all required; token = the plan answer's `token`), keys + from (rerunPlan and rerun) + token (rerun only; exactly these fields)} → 200 ControlResponse (plan: PlanResponse); 400 bad body, 413 body over 1 KB, 404 run not listed, 409 refused, 500 start failed. */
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
  if (body.action === "plan") {
    const plan = planRun(r.root, body.run);
    return plan.ok ? NextResponse.json(plan.plan) : answer("plan", plan);
  }
  if (body.action === "rerunPlan") {
    const plan = rerunPlan(r.root, body.run, body.keys as string[], body.from as string);
    return plan.ok ? NextResponse.json(plan.plan) : answer("rerunPlan", plan);
  }
  if (body.action === "rerun") return answer("rerun", await rerunStart(r.root, body.run, body.keys as string[], body.from as string, body.token as string));
  if (body.action === "start") return answer("start", await startRun(r.root, body.run, body.sha as string, body.startedAt as string, body.token as string));
  const out = body.action === "stop" ? requestStop(r.root, body.run) : body.action === "pause" ? requestPause(r.root, body.run) : await resumeRun(r.root, body.run, undefined, body.upload);
  return answer(body.action, out);
}
