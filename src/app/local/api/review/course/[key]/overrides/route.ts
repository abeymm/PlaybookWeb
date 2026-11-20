import { NextResponse } from "next/server";
import { saveOverrides } from "@/lib/localflow/review/server";
import { gate, type KeyParams } from "../../../../_shared";
import { reviewRootOr503 } from "../../../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PUT /local/api/review/course/<key>/overrides — body {decisions, courseApproved}. The server validates the
 * whole document strictly (400 otherwise), keeps the previous file as <key>.prev.json, and writes
 * <root>/overrides/<key>.json — the only file the review queue ever writes.
 */
export async function PUT(req: Request, ctx: KeyParams) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = reviewRootOr503();
  if ("response" in r) return r.response;
  const { key } = await ctx.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "body must be JSON" }, { status: 400 });
  }
  const out = saveOverrides(r.root, key, body, new Date().toISOString());
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({ ok: true, overrides: out.doc });
}
