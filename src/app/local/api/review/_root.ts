// _root.ts — the review root every /local/api/review handler resolves first (after gate()):
// ?run=<run id> (a run the console lists), else LOCAL_REVIEW_RUN_ROOT.
import { NextResponse } from "next/server";
import { resolveReviewRoot } from "@/lib/localflow/review/runRoot";

export function reviewRootOrError(req: Request): { root: string } | { response: NextResponse } {
  const r = resolveReviewRoot(process.env, new URL(req.url).searchParams.get("run"));
  if (!r.ok) return { response: NextResponse.json({ error: r.error }, { status: r.status }) };
  return { root: r.root };
}
