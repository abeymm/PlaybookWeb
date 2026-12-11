// HoleGrid — one cell per hole. Built holes (done or kept) are buttons that pick the hole shown on the map.

import { cn } from "@/lib/utils";
import { holeCells } from "@/lib/localflow/pipeline/format";
import type { HoleProgress } from "@/lib/localflow/pipeline/types";

const CELL = "flex h-5 w-5 items-center justify-center rounded-full border text-[10px] tabular-nums";

export default function HoleGrid({
  holes,
  shown,
  onPick,
}: {
  holes: HoleProgress;
  shown: number | null;
  onPick: (n: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 text-xs text-muted-foreground">
        holes {holes.done.length} / {holes.expected ?? "?"}
      </div>
      <div className="flex flex-wrap gap-1">
        {holeCells(holes).map((c) => {
          const label = `Hole ${c.number}: ${c.state === "done" ? "done" : c.state === "kept" ? "kept from an earlier attempt" : "not yet"}`;
          const cls = cn(
            CELL,
            c.state === "done" && "border-emerald-500 bg-emerald-500 text-white",
            c.state === "kept" && "border-emerald-500 text-emerald-700 dark:text-emerald-300",
            c.state === "empty" && "border-border/50 text-muted-foreground/50",
            c.number === shown && "ring-2 ring-sky-500 ring-offset-1 ring-offset-card",
          );
          if (c.state === "empty") return <span key={c.number} title={label} className={cls}>{c.number}</span>;
          return (
            <button key={c.number} type="button" title={label} aria-pressed={c.number === shown} onClick={() => onPick(c.number)} className={cn(cls, "cursor-pointer")}>
              {c.number}
            </button>
          );
        })}
      </div>
    </div>
  );
}
