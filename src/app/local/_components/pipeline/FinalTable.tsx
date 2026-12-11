// FinalTable — per shape class: how many shapes the final course file holds, and, when the file records a cleanup, how many it removed.

import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";

export default function FinalTable({ final }: { final: NonNullable<CourseDetailResponse["final"]> }) {
  const { cleanup } = final;
  const heads = ["Shape", "In final course", ...(cleanup ? [`Removed (beyond ${cleanup.limitM} m)`] : [])];
  const classes = [...new Set([...Object.keys(final.counts), ...Object.keys(cleanup?.dropped ?? {})])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const kept = classes.reduce((t, c) => t + (final.counts[c] ?? 0), 0);
  const removed = classes.reduce((t, c) => t + (cleanup?.dropped[c] ?? 0), 0);
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Final course">
      <h2 className="text-sm font-semibold">Final course</h2>
      <div className="max-w-full overflow-x-auto rounded border border-border">
        <table className="w-full whitespace-nowrap text-left text-xs">
          <thead className="text-muted-foreground">
            <tr>{heads.map((h) => <th key={h} className="px-2 py-1 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-border/60">
            {classes.map((cls) => (
              <tr key={cls}>
                <td className="px-2 py-1">{cls}</td>
                <td className="px-2 py-1 tabular-nums">{final.counts[cls] ?? 0}</td>
                {cleanup && <td className="px-2 py-1 tabular-nums">{cleanup.dropped[cls] ?? 0}</td>}
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-2 py-1">Total</td>
              <td className="px-2 py-1 tabular-nums">{kept}</td>
              {cleanup && <td className="px-2 py-1 tabular-nums">{removed}</td>}
            </tr>
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-muted-foreground">Shapes no hole lists: {final.unowned}</p>
      {cleanup ? <p className="text-[11px] text-muted-foreground">Trees cut at the line: {cleanup.treesCut}</p> : <p className="text-[11px] text-muted-foreground">No cleanup record (built by older code).</p>}
    </section>
  );
}
