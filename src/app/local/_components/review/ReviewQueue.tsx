"use client";

// ReviewQueue — /local/review: the courses that need review, MAJOR first. J/K or arrows move, Enter opens.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import { isApprovedHeld, queueCounts, visibleRows } from "@/lib/localflow/review/queue";
import { reviewApiQueue, reviewCoursePage, reviewRunLabel } from "@/lib/localflow/review/urls";
import type { QueueRow } from "@/lib/localflow/review/types";

const TIER_CLASS: Record<string, string> = {
  MAJOR: "border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  MINOR: "border-amber-400 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300",
};

export default function ReviewQueue({ run }: { run?: string }) {
  const router = useRouter();
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const [showOptional, setShowOptional] = useState(false);
  const shown = useMemo(() => (rows ? visibleRows(rows, showOptional) : null), [rows, showOptional]);

  useEffect(() => {
    let cancelled = false;
    fetch(reviewApiQueue(run))
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        if (!cancelled) setRows(j.rows as QueueRow[]);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [run]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !shown) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocus((f) => Math.min(shown.length - 1, f + 1));
      } else if (k === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocus((f) => Math.max(0, f - 1));
      } else if (e.key === "Enter" && shown[focus] && !shown[focus].error) {
        router.push(reviewCoursePage(shown[focus].key, run));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shown, focus, router, run]);

  const counts = rows ? queueCounts(rows) : { mustVerify: 0, optional: 0 };
  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="flex items-baseline gap-3">
        <h1 className="text-lg font-semibold">Course review queue</h1>
        {rows && <span className="text-sm text-muted-foreground">{counts.mustVerify} must verify · {counts.optional} optional (minor flags)</span>}
        <label className="flex cursor-pointer items-center gap-1.5 text-sm">
          <input type="checkbox" checked={showOptional} onChange={(e) => { setShowOptional(e.target.checked); setFocus(0); }} />
          Show optional (minor flags)
        </label>
        <span className="text-sm text-muted-foreground">{reviewRunLabel(run)}</span>
        <span className="ml-auto text-xs text-muted-foreground"><kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Enter</kbd> open</span>
      </div>
      {error && <div className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
      {!rows && !error && <div className="text-sm text-muted-foreground">Loading…</div>}
      {shown && shown.length === 0 && <div className="text-sm text-muted-foreground">Nothing to verify here. Tick “Show optional” to see courses with only minor flags, or check that the root holds runs/&lt;key&gt;/review/review.json.</div>}
      {shown && shown.length > 0 && (
        <table className="w-full max-w-5xl text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3">Course</th><th className="pr-3">State</th><th className="pr-3">Verdict</th>
              <th className="pr-3">Top tier</th><th className="pr-3">Open items</th><th className="pr-3">Progress</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr
                key={r.key}
                onClick={() => !r.error && router.push(reviewCoursePage(r.key, run))}
                className={cn("cursor-pointer border-b border-border/60", i === focus && "bg-accent", r.approved && !r.needsReview && "opacity-60")}
              >
                <td className="py-1.5 pr-3 font-medium">{r.name}{r.error && <div className="text-xs font-normal text-red-600">{r.error}</div>}</td>
                <td className="pr-3">{r.state}</td>
                <td className="pr-3">{r.verdict}</td>
                <td className="pr-3">{r.topTier ? <Chip className={TIER_CLASS[r.topTier]}>{r.topTier}</Chip> : "–"}</td>
                <td className="pr-3 tabular-nums">{r.openItems}</td>
                <td className="pr-3 tabular-nums">{r.decidedItems}/{r.totalItems}</td>
                <td>{r.error ? "unreadable" : isApprovedHeld(r) ? "Approved, still held" : r.approved ? "approved" : !r.needsReview ? "nothing flagged" : r.openItems === 0 ? "ready to approve" : "needs review"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
