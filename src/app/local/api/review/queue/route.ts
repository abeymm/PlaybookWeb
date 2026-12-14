import { NextResponse } from "next/server";
import { listQueue } from "@/lib/localflow/review/server";
import { gate } from "../../_shared";
import { reviewRootOrError } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/review/queue → the course list, ordered for review. */
export async function GET(req: Request) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = reviewRootOrError(req);
  if ("response" in r) return r.response;
  return NextResponse.json({ rows: listQueue(r.root) }, { headers: { "cache-control": "no-store" } });
}
