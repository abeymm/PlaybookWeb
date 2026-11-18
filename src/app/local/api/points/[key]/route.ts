import { NextResponse } from "next/server";
import { runDir } from "@/lib/localflow/config";
import { loadGolfapiPoints } from "@/lib/localflow/golfapiPoints";
import { gate, badKey, type KeyParams } from "../../_shared";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/points/<key> → the GolfAPI green/tee points of the run (`[]` when the run has no raw coordinates). */
export async function GET(req: Request, ctx: KeyParams) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const { key } = await ctx.params;
  const bad = badKey(key);
  if (bad) return bad;
  return NextResponse.json(loadGolfapiPoints(runDir(key)) ?? []);
}
