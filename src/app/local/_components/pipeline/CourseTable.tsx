"use client";

// CourseTable — every course of the run, one row each, with a status filter. Replaces the Pending and Completed lanes.

import { Fragment, useState } from "react";
import Link from "next/link";
import { Chip } from "@/app/admin/_components/ui";
import { cn } from "@/lib/utils";
import { archiveChips, folderGone } from "@/lib/localflow/pipeline/archiveText";
import { capRows, courseHref, formatDuration, localTime, shortKey } from "@/lib/localflow/pipeline/format";
import {
  COURSE_FILTERS, courseFilterCounts, courseNotes, effectiveCourseFilter, filterCourses, statusLabel, visibleFilters, type CourseFilter,
} from "@/lib/localflow/pipeline/courseRowText";
import type { CourseRow, CourseStatus } from "@/lib/localflow/pipeline/types";
import { STATUS_CLASS } from "./CompletedLane";
import LogTail from "./LogTail";

const CHIP_CLASS: Record<CourseStatus, string> = {
  running: "border-emerald-500 text-emerald-800 dark:text-emerald-300",
  pending: "border-border text-foreground",
  done: STATUS_CLASS.ok,
  failed: STATUS_CLASS.failed,
  cutOff: STATUS_CLASS.paused,
  skipped: STATUS_CLASS.skipped,
  other: STATUS_CLASS.other,
  notInThisStart: STATUS_CLASS.stopped,
};

function CourseLine({ row, runId, linkable, resumable }: { row: CourseRow; runId: string; linkable: boolean; resumable: boolean }) {
  const [showLog, setShowLog] = useState(false);
  const label = row.name ?? shortKey(row.key);
  const finished = row.status !== "running" && row.status !== "pending" && row.status !== "notInThisStart";
  const notes = courseNotes(row, resumable);
  return (
    <Fragment>
      <tr className={cn("align-top", !row.thisStart && "opacity-60")} title={row.thisStart ? undefined : "not from this start"}>
        <td className="max-w-0 px-2 py-1.5">
          <div className="flex items-center gap-2">
            {row.position !== null && <span className="w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{row.position}</span>}
            <Link href={courseHref(runId, row.key)} className="min-w-0 flex-1 truncate underline" title={row.key}>{label}</Link>
            {linkable && row.status === "done" && !folderGone(row.archive) && (
              <Link href={`/local/review/${encodeURIComponent(row.key)}`} className="shrink-0 text-xs text-muted-foreground underline" title="Open in review">review</Link>
            )}
          </div>
        </td>
        <td className="px-2 py-1.5 text-xs text-muted-foreground">{row.state ?? "–"}</td>
        <td className="px-2 py-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <Chip className={CHIP_CLASS[row.status]}>{statusLabel(row.status)}</Chip>
            {row.archive && archiveChips(row.archive).map((c) => <Chip key={c.text} className={STATUS_CLASS[c.tone]}>{c.text}</Chip>)}
          </div>
        </td>
        <td className="px-2 py-1.5 text-xs tabular-nums text-muted-foreground">{row.attempt ?? "–"}</td>
        <td className="px-2 py-1.5 text-xs tabular-nums text-muted-foreground">{row.seconds === null ? "–" : formatDuration(row.seconds)}</td>
        <td className="px-2 py-1.5 text-xs text-muted-foreground">{finished ? localTime(row.endedAt) : "–"}</td>
        <td className="px-2 py-1.5 text-xs text-muted-foreground">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {notes.map((n, i) => <span key={`${i}-${n}`}>{n}</span>)}
            {(row.status === "failed" || row.status === "cutOff") && (
              <button type="button" onClick={() => setShowLog((v) => !v)} className="underline">{showLog ? "Hide log" : "Log"}</button>
            )}
          </div>
        </td>
      </tr>
      {showLog && (
        <tr><td colSpan={7} className="px-2 py-1.5"><LogTail runId={runId} courseKey={row.key} poll={false} /></td></tr>
      )}
    </Fragment>
  );
}

export default function CourseTable({ rows, runId, linkable, resumable }: { rows: CourseRow[]; runId: string; linkable: boolean; resumable: boolean }) {
  const [chosen, setFilter] = useState<CourseFilter>("all");
  const counts = courseFilterCounts(rows);
  const filter = effectiveCourseFilter(chosen, counts);
  const { shown, more } = capRows(filterCourses(rows, filter));
  const visible = new Set(visibleFilters(counts));
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Courses">
      <h2 className="text-sm font-semibold">Courses ({rows.length})</h2>
      <div className="flex flex-wrap gap-1">
        {COURSE_FILTERS.filter((f) => visible.has(f.id)).map((f) => (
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
      {shown.length > 0 && (
        <div className="max-h-96 overflow-auto rounded border border-border bg-card">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="sticky top-0 z-10 border-b border-border bg-card text-left text-xs text-muted-foreground">
                <th className="w-[28%] px-2 py-1.5 font-medium">Course</th>
                <th className="w-12 px-2 py-1.5 font-medium">State</th>
                <th className="w-44 px-2 py-1.5 font-medium">Status</th>
                <th className="w-16 px-2 py-1.5 font-medium">Attempt</th>
                <th className="w-20 px-2 py-1.5 font-medium">Time taken</th>
                <th className="w-32 px-2 py-1.5 font-medium">Ended</th>
                <th className="px-2 py-1.5 font-medium">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {shown.map((r) => <CourseLine key={r.key} row={r} runId={runId} linkable={linkable} resumable={resumable} />)}
            </tbody>
          </table>
        </div>
      )}
      {more > 0 && <p className="text-xs text-muted-foreground">and {more} more</p>}
    </section>
  );
}
