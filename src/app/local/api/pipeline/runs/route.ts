import { NextResponse } from "next/server";
import { listRuns } from "@/lib/localflow/pipeline/server";
import type { RunsResponse } from "@/lib/localflow/pipeline/types";
import { gate } from "../../_shared";
import { runsRootOr503 } from "../_root";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /local/api/pipeline/runs → the run folders under LOCAL_PIPELINE_RUNS_ROOT (live first, then newest). */
export async function GET(req: Request) {
  const blocked = gate(req);
  if (blocked) return blocked;
  const r = runsRootOr503();
  if ("response" in r) return r.response;
  const body: RunsResponse = { runs: listRuns(r.root) };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
