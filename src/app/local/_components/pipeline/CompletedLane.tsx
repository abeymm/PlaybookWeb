"use client";

// CompletedLane — finished courses with a status filter. Unknown statuses are shown as received.

import { useState } from "react";
import Link from "next/link";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import {
  capRows,
  completedBucket,
  completedCounts,
  courseHref,
  filterCompleted,
  formatDuration,
  localTime,
  shortKey,
  type CompletedFilter,
} from "@/lib/localflow/pipeline/format";
import type { CompletedItem } from "@/lib/localflow/pipeline/types";
import LogTail from "./LogTail";

const FILTERS: { id: CompletedFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ok", label: "OK" },
  { id: "failed", label: "Failed" },
  { id: "skipped", label: "Skipped" },
  { id: "other", label: "Other" },
];

export const STATUS_CLASS: Record<string, string> = {
  ok: "border-emerald-500 bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  failed: "border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  skipped: "border-border bg-muted text-muted-foreground",
  other: "border-border text-foreground",
};

function Row({ item, runId, linkable }: { item: CompletedItem; runId: string; linkable: boolean }) {
  const [showLog, setShowLog] = useState(false);
  const label = item.name ?? shortKey(item.key);
  return (
    <li className={cn("flex flex-col gap-1 px-2 py-1.5 text-sm", !item.thisStart && "opacity-60")} title={item.thisStart ? undefined : "from an earlier start"}>
      <div className="flex items-center gap-2">
        <Link href={courseHref(runId, item.key)} className="min-w-0 flex-1 truncate underline" title={item.key}>{label}</Link>
        {linkable && item.status === "ok" && (
          <Link href={`/local/review/${encodeURIComponent(item.key)}`} className="shrink-0 text-xs text-muted-foreground underline" title="Open in review">review</Link>
        )}
        <Chip className={STATUS_CLASS[completedBucket(item.status)]}>{item.status}</Chip>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {item.failureClass && <span>{item.failureClass}</span>}
        <span>attempt {item.attempt}</span>
        <span className="tabular-nums">{formatDuration(item.seconds)}</span>
        <span>{localTime(item.endedAt)}</span>
        {item.mayRetry && <Chip className="border-amber-500 text-amber-800 dark:text-amber-300">may retry</Chip>}
        {item.retryOnResume && <Chip className="border-amber-500 text-amber-800 dark:text-amber-300">retries on resume</Chip>}
        {item.status === "failed" && (
          <button type="button" onClick={() => setShowLog((v) => !v)} className="underline">
            {showLog ? "Hide log" : "Log"}
          </button>
        )}
      </div>
      {showLog && <LogTail runId={runId} courseKey={item.key} poll={false} />}
    </li>
  );
}

export default function CompletedLane({ items, runId, linkable }: { items: CompletedItem[]; runId: string; linkable: boolean }) {
  const [filter, setFilter] = useState<CompletedFilter>("all");
  const counts = completedCounts(items);
  const filtered = filterCompleted(items, filter);
  const { shown, more } = capRows(filtered);
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Completed">
      <h2 className="text-sm font-semibold">Completed ({items.length})</h2>
      <div className="flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs",
              filter === f.id ? "border-primary bg-accent font-medium" : "border-border text-muted-foreground hover:text-foreground"
            )}
          >
            {f.label} {counts[f.id]}
          </button>
        ))}
      </div>
      {shown.length === 0 && <p className="text-xs text-muted-foreground">Nothing here.</p>}
      <ul className="flex flex-col divide-y divide-border/60 rounded border border-border bg-card">
        {shown.map((i) => (
          <Row key={`${i.key}-${i.attempt}`} item={i} runId={runId} linkable={linkable} />
        ))}
      </ul>
      {more > 0 && <p className="text-xs text-muted-foreground">and {more} more</p>}
    </section>
  );
}
