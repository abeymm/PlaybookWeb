// PendingLane — courses still to run, in order. At most 200 rows are drawn.

import { Chip } from "@/app/admin/_components/ui";
import { capRows, pendingChip, shortKey } from "@/lib/localflow/pipeline/format";
import type { PendingItem } from "@/lib/localflow/pipeline/types";

const CHIP_TONE = {
  amber: "border-amber-500 bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  red: "border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
};

function PriorChip({ item }: { item: PendingItem }) {
  const chip = pendingChip(item);
  return chip && <Chip className={CHIP_TONE[chip.tone]} title={chip.title}>{chip.text}</Chip>;
}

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
            <PriorChip item={p} />
          </li>
        ))}
      </ul>
      {more > 0 && <p className="text-xs text-muted-foreground">and {more} more</p>}
    </section>
  );
}
