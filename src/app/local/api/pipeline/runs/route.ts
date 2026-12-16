import { NextResponse } from "next/server";
import { driveReady, driveReason, templateUpload, templateUsable, uploadReady } from "@/lib/localflow/pipeline/newRunServer";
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
  const body: RunsResponse = {
    runs: listRuns(r.root).map((x) => ({ ...x, canCopy: x.hasRunFile && templateUsable(r.root, x.id), upload: templateUpload(r.root, x.id) })),
    uploadReady: uploadReady(),
    driveReady: driveReady(),
    driveReason: driveReason(),
  };
  return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
}
