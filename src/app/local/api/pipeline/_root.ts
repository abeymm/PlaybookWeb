// _root.ts — the runs root every /local/api/pipeline handler resolves first (after gate()).
import { NextResponse } from "next/server";
import { getRunsRoot } from "@/lib/localflow/pipeline/paths";

export function runsRootOr503(): { root: string } | { response: NextResponse } {
  const r = getRunsRoot();
  if (!r.ok) return { response: NextResponse.json({ error: r.error }, { status: 503 }) };
  return { root: r.root };
}
