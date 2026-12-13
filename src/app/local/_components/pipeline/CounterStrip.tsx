// CounterStrip — the numbers, plus the notes line.

import { totalsLine } from "@/lib/localflow/pipeline/archiveText";
import { formatDuration } from "@/lib/localflow/pipeline/format";
import type { BoardResponse } from "@/lib/localflow/pipeline/types";

function Counter({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded border border-border bg-card px-3 py-1.5">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="text-base font-semibold tabular-nums">{value}</div>
    </div>
  );
}

const num = (n: number | null) => (n === null ? "–" : String(n));

export function boardNotes(board: BoardResponse): string[] {
  const notes: string[] = [];
  if (board.run.worklistChanged) notes.push("The work list file changed since this run started.");
  if (board.counts.pending === null) notes.push("Pending is unknown for this run: it was made before the run file existed.");
  if (board.run.pass) notes.push("Reprocess passes are not shown yet.");
  return notes;
}

export default function CounterStrip({ board }: { board: BoardResponse }) {
  const c = board.counts;
  const notes = boardNotes(board);
  const uploads = totalsLine(board.archiveTotals);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Counter label="To run" value={num(c.toRun)} />
        <Counter label="Pending" value={num(c.pending)} />
        <Counter label="Running" value={String(c.current)} />
        <Counter label="OK" value={String(c.ok)} />
        <Counter label="Failed" value={String(c.failed)} />
        {c.interrupted > 0 && <Counter label={board.control.resumable ? "Paused" : "Stopped"} value={String(c.interrupted)} />}
        <Counter label="Skipped" value={String(c.skipped)} />
        {c.other > 0 && <Counter label="Other" value={String(c.other)} />}
        <Counter label="Average per course" value={formatDuration(board.eta.meanOkSeconds)} />
        <Counter label="Time left (estimate)" value={formatDuration(board.eta.remainingSeconds)} />
      </div>
      {uploads && <p className="text-xs text-muted-foreground">{uploads}</p>}
      {notes.map((n) => (
        <p key={n} className="text-xs text-amber-700 dark:text-amber-300">{n}</p>
      ))}
    </div>
  );
}
