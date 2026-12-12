// CourseHeader — back link, course name, state, status chip, attempt and elapsed time of the drill-down page.

import Link from "next/link";
import { Chip } from "@/app/admin/_components/ui";
import { attemptLabel, completedBucket, shortKey } from "@/lib/localflow/pipeline/format";
import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";
import { STATUS_CLASS } from "./CompletedLane";
import Elapsed from "./Elapsed";
import RerunButton from "./RerunButton";

function statusLabel(d: CourseDetailResponse): string {
  if (d.lane === "current") return "running";
  if (d.lane === "completed") return d.attempts[0] ? attemptLabel(d.attempts[0], d.run.resumable) : "completed";
  return d.lane;
}

function statusClass(d: CourseDetailResponse): string {
  if (d.lane === "current") return "border-sky-500 bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300";
  if (d.lane === "completed" && d.attempts[0]?.interrupted) return STATUS_CLASS[statusLabel(d).toLowerCase()];
  if (d.lane === "completed") return STATUS_CLASS[completedBucket(statusLabel(d))];
  return "border-border text-muted-foreground";
}

export function BackLink({ runId }: { runId: string }) {
  return <Link href={`/local/pipeline?run=${encodeURIComponent(runId)}`} className="self-start text-sm underline">← Board</Link>;
}

export default function CourseHeader({ detail }: { detail: CourseDetailResponse }) {
  const since = detail.runningSince;
  const fallback = since ? Math.max(0, (Date.parse(detail.generatedAt) - Date.parse(since)) / 1000) : 0;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <BackLink runId={detail.run.id} />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h1 className="min-w-0 break-words text-lg font-semibold">{detail.name ?? shortKey(detail.key)}</h1>
        {detail.state && <span className="break-words text-sm text-muted-foreground">{detail.state}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Chip className={`${statusClass(detail)} max-w-full whitespace-normal break-words`}>{statusLabel(detail)}</Chip>
        {detail.stalled && (
          <Chip className="border-amber-500 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" title="the batch is not running; this marker was left behind">
            stalled
          </Chip>
        )}
        {detail.attempt !== null && <span>attempt {detail.attempt}</span>}
        {since && <Elapsed startedAt={since} fallback={fallback} ticking={!detail.stalled} />}
        <RerunButton detail={detail} />
      </div>
      <div className="max-w-full truncate text-[10px] text-muted-foreground" title={detail.key}>{detail.key}</div>
    </div>
  );
}
