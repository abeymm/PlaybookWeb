import { NextResponse } from "next/server";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import { loadCourseDetail } from "@/lib/localflow/pipeline/server";
import { badKey, gate } from "../../_shared";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/pipeline/course?run=<id>&key=<key> → one course in a run (attempts, stages, holes, quality check); vendor ids hidden. */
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
  const res = loadCourseDetail(r.root, id, key);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
  return NextResponse.json(res.course, { headers: { "cache-control": "no-store" } });
}
