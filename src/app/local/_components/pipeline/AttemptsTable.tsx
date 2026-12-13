// AttemptsTable — the ledger rows of one course, newest first. Scrolls sideways inside its own box.

import { UPLOAD_ONLY_LABEL } from "@/lib/localflow/pipeline/archiveText";
import { attemptStatusView, formatDuration, localTime } from "@/lib/localflow/pipeline/format";
import type { AttemptRow } from "@/lib/localflow/pipeline/types";

const HEADS = ["Attempt", "Started", "Ended", "Duration", "Status", "Failure class"];

export default function AttemptsTable({ attempts }: { attempts: AttemptRow[] }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Attempts">
      <h2 className="text-sm font-semibold">Attempts</h2>
      {attempts.length === 0 ? (
        <p className="text-xs text-muted-foreground">No finished attempt yet.</p>
      ) : (
        <div className="max-w-full overflow-x-auto rounded border border-border">
          <table className="w-full whitespace-nowrap text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>{HEADS.map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {attempts.map((a, i) => (
                <tr key={`${a.attempt}-${i}`}>
                  <td className="px-2 py-1 tabular-nums">
                    {a.attempt}
                    {a.rerunFrom && <span className="ml-1 text-[10px] text-muted-foreground">run again from {a.rerunFrom}</span>}
                    {a.uploadOnly && <span className="ml-1 text-[10px] text-muted-foreground" title="the steps were not run again">{UPLOAD_ONLY_LABEL}</span>}
                    {!a.thisStart && <span className="ml-1 text-[10px] text-muted-foreground" title="from an earlier start">earlier start</span>}
                  </td>
                  <td className="px-2 py-1">{localTime(a.startedAt)}</td>
                  <td className="px-2 py-1">{localTime(a.endedAt)}</td>
                  <td className="px-2 py-1 tabular-nums">{formatDuration(a.seconds)}</td>
                  <td className={a.interrupted ? "px-2 py-1 text-muted-foreground" : "px-2 py-1"}>{attemptStatusView(a).text}</td>
                  <td className="px-2 py-1">{a.failureClass ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
