import { NextResponse } from "next/server";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { loadHole } from "@/lib/localflow/pipeline/server";
import { badKey, gate } from "../../_shared";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/pipeline/hole?run=<id>&key=<key>&n=<1..99> → one hole's shapes from the hole file ([lng, lat] order). */
export async function GET(req: Request) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = runsRootOr503();
  if ("response" in r) return r.response;
  const params = new URL(req.url).searchParams;
  const key = params.get("key") ?? "";
  const bad = badKey(key);
  if (bad) return bad;
  const id = params.get("run");
  if (!isValidRunId(id)) return NextResponse.json({ error: "invalid run id" }, { status: 400 });
  const raw = params.get("n") ?? "";
  if (!/^\d{1,2}$/.test(raw)) return NextResponse.json({ error: "invalid hole number" }, { status: 400 });
  const res = loadHole(r.root, id, key, Number(raw));
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res.hole, { headers: { "cache-control": "no-store" } });
}
