// _root.ts — the review root every /local/api/review handler resolves first (after gate()).
import { NextResponse } from "next/server";
import { getReviewRoot } from "@/lib/localflow/review/paths";

export function reviewRootOr503(): { root: string } | { response: NextResponse } {
  const r = getReviewRoot();
  if (!r.ok) return { response: NextResponse.json({ error: r.error }, { status: 503 }) };
  return { root: r.root };
}
