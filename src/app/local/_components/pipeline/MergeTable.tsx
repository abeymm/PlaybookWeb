// MergeTable — per shape class: how many shapes the hole windows saw, and how many are left after the merge across holes.

import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";

const HEADS = ["Shape", "Seen in hole windows", "After merge"];

export default function MergeTable({ merge }: { merge: NonNullable<CourseDetailResponse["merge"]> }) {
  const rows = Object.entries(merge.counts).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const total = rows.reduce((t, [, c]) => ({ raw: t.raw + c.raw, merged: t.merged + c.merged }), { raw: 0, merged: 0 });
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Merge across holes">
      <h2 className="text-sm font-semibold">Merge across holes</h2>
      <div className="max-w-full overflow-x-auto rounded border border-border">
        <table className="w-full whitespace-nowrap text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>{HEADS.map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {rows.map(([cls, c]) => (
              <tr key={cls}>
                <td className="px-2 py-1">{cls}</td>
                <td className="px-2 py-1 tabular-nums">{c.raw}</td>
                <td className="px-2 py-1 tabular-nums">{c.merged}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-2 py-1">Total</td>
              <td className="px-2 py-1 tabular-nums">{total.raw}</td>
              <td className="px-2 py-1 tabular-nums">{total.merged}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
