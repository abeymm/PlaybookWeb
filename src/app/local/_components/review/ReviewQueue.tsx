"use client";

// ReviewQueue — /local/review: the courses that need review, MAJOR first. J/K or arrows move, Enter opens.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import type { QueueRow } from "@/lib/localflow/review/types";

const TIER_CLASS: Record<string, string> = {
  MAJOR: "border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  MINOR: "border-amber-400 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300",
};

export default function ReviewQueue() {
  const router = useRouter();
  const [rows, setRows] = useState<QueueRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/local/api/review/queue")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
        if (!cancelled) setRows(j.rows as QueueRow[]);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || !rows) return;
      const k = e.key.toLowerCase();
      if (k === "j" || e.key === "ArrowDown") {
        e.preventDefault();
        setFocus((f) => Math.min(rows.length - 1, f + 1));
      } else if (k === "k" || e.key === "ArrowUp") {
        e.preventDefault();
        setFocus((f) => Math.max(0, f - 1));
      } else if (e.key === "Enter" && rows[focus] && !rows[focus].error) {
        router.push(`/local/review/${encodeURIComponent(rows[focus].key)}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rows, focus, router]);

  const open = rows?.filter((r) => !r.error && r.needsReview && !r.approved).length ?? 0;
  return (
    <div className="flex flex-col gap-3 p-6">
      <div className="flex items-baseline gap-3">
        <h1 className="text-lg font-semibold">Course review queue</h1>
        {rows && <span className="text-sm text-muted-foreground">{open} of {rows.length} courses need review</span>}
        <span className="ml-auto text-xs text-muted-foreground"><kbd>J</kbd>/<kbd>K</kbd> move · <kbd>Enter</kbd> open</span>
      </div>
      {error && <div className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</div>}
      {!rows && !error && <div className="text-sm text-muted-foreground">Loading…</div>}
      {rows && rows.length === 0 && <div className="text-sm text-muted-foreground">No review packs under this root (expected runs/&lt;key&gt;/review/review.json).</div>}
      {rows && rows.length > 0 && (
        <table className="w-full max-w-5xl text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="py-1.5 pr-3">Course</th><th className="pr-3">State</th><th className="pr-3">Verdict</th>
              <th className="pr-3">Top tier</th><th className="pr-3">Open items</th><th className="pr-3">Progress</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr
                key={r.key}
                onClick={() => !r.error && router.push(`/local/review/${encodeURIComponent(r.key)}`)}
                className={cn("cursor-pointer border-b border-border/60", i === focus && "bg-accent", r.approved && "opacity-60")}
              >
                <td className="py-1.5 pr-3 font-medium">{r.name}{r.error && <div className="text-xs font-normal text-red-600">{r.error}</div>}</td>
                <td className="pr-3">{r.state}</td>
                <td className="pr-3">{r.verdict}</td>
                <td className="pr-3">{r.topTier ? <Chip className={TIER_CLASS[r.topTier]}>{r.topTier}</Chip> : "–"}</td>
                <td className="pr-3 tabular-nums">{r.openItems}</td>
                <td className="pr-3 tabular-nums">{r.decidedItems}/{r.totalItems}</td>
                <td>{r.error ? "unreadable" : r.approved ? "approved" : !r.needsReview ? "nothing flagged" : r.openItems === 0 ? "ready to approve" : "needs review"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
