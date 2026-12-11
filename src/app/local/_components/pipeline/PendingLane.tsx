// PendingLane — courses still to run, in order. At most 200 rows are drawn.

import { Chip } from "@/app/admin/_components/ui";
import { capRows, shortKey } from "@/lib/localflow/pipeline/format";
import type { PendingItem } from "@/lib/localflow/pipeline/types";

export default function PendingLane({ items }: { items: PendingItem[] | null }) {
  const { shown, more } = capRows(items ?? []);
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Pending">
      <h2 className="text-sm font-semibold">Pending{items ? ` (${items.length})` : ""}</h2>
      {items === null && <p className="text-xs text-muted-foreground">Unknown for this run.</p>}
      {items && items.length === 0 && <p className="text-xs text-muted-foreground">Nothing waiting.</p>}
      <ul className="flex flex-col divide-y divide-border/60 rounded border border-border bg-card">
        {shown.map((p) => (
          <li key={p.key} className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <span className="w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{p.position}</span>
            <span className="min-w-0 flex-1 truncate" title={p.key}>{p.name ?? shortKey(p.key)}</span>
            {p.state && <span className="text-xs text-muted-foreground">{p.state}</span>}
            {p.priorAttempts > 0 && (
              <Chip
                className="border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
                title={p.lastPriorFailureClass ? `Last failure: ${p.lastPriorFailureClass}` : "No failure class recorded"}
              >
                failed before ×{p.priorAttempts}
              </Chip>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-xs text-muted-foreground">and {more} more</p>}
    </section>
  );
}
