// StageStrip — one chip per pipeline stage. `showSeconds` adds the stage time to each chip (course page).

import { cn } from "@/lib/utils";
import { formatDuration, stageClass } from "@/lib/localflow/pipeline/format";
import type { StageCell } from "@/lib/localflow/pipeline/types";

export default function StageStrip({ stages, showSeconds = false }: { stages: StageCell[]; showSeconds?: boolean }) {
  return (
    <div className="flex flex-wrap gap-1" aria-label="Stages">
      {stages.map((s) => (
        <span
          key={s.name}
          title={`${s.name}: ${s.state}${s.seconds === null ? "" : `, ${formatDuration(s.seconds)}`}`}
          className={cn("rounded border px-1.5 py-0.5 text-[10px] leading-none", stageClass(s.state))}
        >
          {s.name}
          {showSeconds && s.seconds !== null ? ` ${formatDuration(s.seconds)}` : ""}
        </span>
      ))}
    </div>
  );
}
