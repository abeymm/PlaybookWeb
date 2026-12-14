import { NextResponse } from "next/server";
import { loadCourse } from "@/lib/localflow/review/server";
import { gate, type KeyParams } from "../../../_shared";
import { reviewRootOrError } from "../../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/review/course/<key> → review.json + qc summary + course data + current overrides. */
export async function GET(req: Request, ctx: KeyParams) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = reviewRootOrError(req);
  if ("response" in r) return r.response;
  const { key } = await ctx.params;
  const out = loadCourse(r.root, key);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json(out.payload, { headers: { "cache-control": "no-store" } });
}
