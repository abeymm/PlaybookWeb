import { NextResponse } from "next/server";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { listRuns } from "@/lib/localflow/pipeline/server";
import type { WorklistRequest } from "@/lib/localflow/pipeline/types";
import { addCourses, searchCourses } from "@/lib/localflow/pipeline/worklistServer";
import { writeGate } from "../../_shared";
import { bad, MAX_BODY_BYTES, readCapped } from "../_body";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEARCH_FIELDS = new Set(["run", "action", "query", "state"]);
const ADD_FIELDS = new Set(["run", "action", "keys"]);

/** The body as a typed request; null for anything else (unknown fields and wrong types included). Value rules are checked by the server functions. */
async function readBody(req: Request): Promise<WorklistRequest | null> {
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
  if (!isValidRunId(o.run)) return null;
  const names = Object.keys(o);
  if (o.action === "search") {
    if (!names.every((n) => SEARCH_FIELDS.has(n)) || typeof o.query !== "string") return null;
    if (o.state !== undefined && typeof o.state !== "string") return null;
    return { run: o.run, action: "search", query: o.query, ...(o.state === undefined ? {} : { state: o.state }) };
  }
  if (o.action === "add") {
    if (!names.every((n) => ADD_FIELDS.has(n)) || !Array.isArray(o.keys) || !o.keys.every((k) => typeof k === "string")) return null;
    return { run: o.run, action: "add", keys: o.keys as string[] };
  }
  return null;
}

/** POST /local/api/pipeline/worklist {run, action: "search", query, state?} → SearchResponse; {run, action: "add", keys} → AddResponse; 400 bad body or input, 413 body over 1 KB, 404 run not listed, 409 refused, 500 tool failed, 503 runs root not set. */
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
  const out = body.action === "search"
    ? await searchCourses(r.root, body.run, { query: body.query, state: body.state })
    : await addCourses(r.root, body.run, body.keys);
  if (!out.ok) return bad(out.error, out.status);
  return NextResponse.json("search" in out ? out.search : out.add);
}
