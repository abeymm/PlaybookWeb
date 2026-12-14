import { NextResponse } from "next/server";
import { MAX_BODY_BYTES } from "@/lib/localflow/review/parse";
import { saveOverrides } from "@/lib/localflow/review/server";
import { gate, type KeyParams } from "../../../../_shared";
import { reviewRootOrError } from "../../../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PUT /local/api/review/course/<key>/overrides — a patch {rev, decision} or {rev, courseApproved}. 400 invalid, 409
 * stale rev or unreadable file, 413 over 256 KB. Archives the old file to overrides/history/ and writes
 * <root>/overrides/<key>.json atomically — the only file the review queue ever writes.
 */
export async function PUT(req: Request, ctx: KeyParams) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = reviewRootOrError(req);
  if ("response" in r) return r.response;
  const { key } = await ctx.params;
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return NextResponse.json({ error: "body too large" }, { status: 413 });
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) return NextResponse.json({ error: "body too large" }, { status: 413 });
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "body must be JSON" }, { status: 400 });
  }
  const out = saveOverrides(r.root, key, body, new Date().toISOString());
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({ ok: true, overrides: out.doc });
}
