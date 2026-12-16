import { NextResponse } from "next/server";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { createNewRun, planNewRun, type NewRunInput } from "@/lib/localflow/pipeline/newRunServer";
import { listRuns } from "@/lib/localflow/pipeline/server";
import type { ControlError, NewRunCreated } from "@/lib/localflow/pipeline/types";
import { writeGate } from "../../_shared";
import { bad, MAX_BODY_BYTES, readCapped } from "../_body";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PLAN_FIELDS = ["action", "folder", "name", "template", "workers"];
const CREATE_FIELDS = [...PLAN_FIELDS, "token"].sort();
/** Optional fields: when present they must be real booleans; absent means false. */
const OPTIONAL_FLAGS = ["drive", "removeLocal", "upload"];
const TOKEN = /^[0-9a-f]{64}$/;

type Body = NewRunInput & { action: "plan" | "create"; token?: string };

/** The body as a typed request; null for anything else (unknown fields and wrong types included). Value rules are checked by the server functions. */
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
  const o = v as Record<string, unknown>;
  if (o.action !== "plan" && o.action !== "create") return null;
  const keys = Object.keys(o).filter((k) => !OPTIONAL_FLAGS.includes(k)).sort();
  if (keys.join() !== (o.action === "create" ? CREATE_FIELDS : PLAN_FIELDS).join()) return null;
  if (OPTIONAL_FLAGS.some((k) => Object.hasOwn(o, k) && typeof o[k] !== "boolean")) return null;
  const { template, name, folder, workers, token } = o;
  if (!isValidRunId(template) || typeof name !== "string" || typeof folder !== "string" || typeof workers !== "number" || !Number.isInteger(workers)) return null;
  const flags = { upload: o.upload === true, removeLocal: o.removeLocal === true, drive: o.drive === true };
  if (o.action === "plan") return { action: "plan", template, name, folder, workers, ...flags };
  return typeof token === "string" && TOKEN.test(token) ? { action: "create", template, name, folder, workers, ...flags, token } : null;
}

/** POST /local/api/pipeline/newrun {action: "plan" | "create", template, name, folder, workers, upload?, removeLocal? and drive? (booleans, default false; drive with either of the others is a 400), token (create only)} → plan: NewRunPlan; create: {ok, run}; 400 bad body or name, 413 body over 1 KB, 404 template not listed, 409 refused, 500 failed, 503 runs root not set. */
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
  if (!listRuns(r.root).some((x) => x.id === body.template)) return bad("no such run", 404);
  const out = body.action === "plan" ? planNewRun(r.root, body) : await createNewRun(r.root, { ...body, token: body.token as string });
  if (!out.ok) return NextResponse.json({ error: out.error, detail: out.detail } satisfies ControlError, { status: out.status });
  return NextResponse.json("plan" in out ? out.plan : ({ ok: true, run: out.run, ...(out.note === undefined ? {} : { note: out.note }) } satisfies NewRunCreated));
}
