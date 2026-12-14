import { NextResponse } from "next/server";
import { readLayerFile } from "@/lib/localflow/review/server";
import { gate } from "../../../../../_shared";
import { reviewRootOrError } from "../../../../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/review/course/<key>/layer/<aerial|hillshade|osm> → only a file named in review.json `layers`. */
export async function GET(req: Request, ctx: { params: Promise<{ key: string; name: string }> }) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = reviewRootOrError(req);
  if ("response" in r) return r.response;
  const { key, name } = await ctx.params;
  const out = readLayerFile(r.root, key, name);
  if (!out.ok) return NextResponse.json({ error: out.error }, { status: out.status });
  return new NextResponse(new Uint8Array(out.bytes), { headers: { "content-type": out.contentType, "cache-control": out.contentType.startsWith("image/") ? "private, max-age=600" : "no-store" } });
}
