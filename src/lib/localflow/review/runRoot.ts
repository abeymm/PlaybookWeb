// runRoot.ts — which folder the review pages and /local/api/review/* read: a run the pipeline console lists
// (?run=<run id>) or, without one, LOCAL_REVIEW_RUN_ROOT. The browser sends an id, never a folder path.

import path from "node:path";
import { lstatOrNull } from "@/lib/localflow/pipeline/lstatOrNull";
import { getRunsRoot, isValidRunId, runDir } from "@/lib/localflow/pipeline/paths";
import { isRunFolder, listRuns, type ServerOpts } from "@/lib/localflow/pipeline/server";
import { getReviewRoot } from "./paths";

export type ReviewRootResult = { ok: true; root: string } | { ok: false; status: number; error: string };

/** `run` is the raw ?run value (null = absent; "" counts as present and is invalid). The listing is the guard in front of the write. */
export function resolveReviewRoot(env: Record<string, string | undefined>, run: string | null, opts?: ServerOpts): ReviewRootResult {
  if (run === null) {
    const r = getReviewRoot(env);
    return r.ok ? r : { ok: false, status: 503, error: r.error };
  }
  const runs = getRunsRoot(env);
  if (!runs.ok) return { ok: false, status: 503, error: runs.error };
  if (!isValidRunId(run)) return { ok: false, status: 400, error: "invalid run id" };
  if (!listRuns(runs.root, opts).some((r) => r.id === run)) return { ok: false, status: 404, error: "no such run" };
  // The list is cached (5 s): look again, uncached, before the root is used (a link swapped in would be written through).
  const root = runDir(runs.root, run);
  const parts = run.split("/");
  const real = parts.every((_, i) => lstatOrNull(path.join(runs.root, ...parts.slice(0, i + 1)))?.isDirectory() === true);
  if (!real || !isRunFolder(root)) return { ok: false, status: 404, error: "no such run" };
  return { ok: true, root };
}
