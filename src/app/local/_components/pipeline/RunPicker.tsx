// RunPicker — run select plus the facts of the chosen run.

import { Chip } from "@/app/admin/_components/ui";
import { localTime } from "@/lib/localflow/pipeline/format";
import type { BoardRun, RunListItem } from "@/lib/localflow/pipeline/types";

function statusChip(run: BoardRun) {
  if (!run.hasRunFile) return <Chip className="border-border bg-muted text-muted-foreground">Old run: no run file</Chip>;
  if (run.live) return <Chip className="border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">Running</Chip>;
  return <Chip className="border-border bg-muted text-muted-foreground">Not running</Chip>;
}

function Fact({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <span className="min-w-0 max-w-full break-all text-xs text-muted-foreground" title={title}>
      {label} <span className="font-medium text-foreground">{value}</span>
    </span>
  );
}

export default function RunPicker({
  runs,
  selected,
  run,
  onSelect,
}: {
  runs: RunListItem[];
  selected: string | null;
  run: BoardRun | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
      <label className="flex min-w-0 max-w-full items-center gap-2 text-sm">
        <span className="text-muted-foreground">Run</span>
        <select
          value={selected ?? ""}
          onChange={(e) => onSelect(e.target.value)}
          className="min-w-0 max-w-full rounded border border-border bg-card px-2 py-1 text-sm"
        >
          {runs.map((r) => (
            <option key={r.id} value={r.id}>
              {r.live ? "● live " : ""}
              {r.id}
              {r.startedAt ? ` (${localTime(r.startedAt)})` : ""}
            </option>
          ))}
        </select>
      </label>
      {run && (
        <>
          {!run.hasRunFile && statusChip(run)}
          <Fact label="Started" value={localTime(run.startedAt)} />
          <Fact label="Workers" value={run.workers === null ? "–" : String(run.workers)} />
          <Fact label="Commit" value={run.gitCommit ?? "–"} />
          <Fact label="Stages" value={run.stagesArg ?? "–"} title={run.stagesArg ? `Stages: ${run.stagesArg}` : "Stage list not recorded"} />
        </>
      )}
    </div>
  );
}
