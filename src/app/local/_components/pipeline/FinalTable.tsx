// FinalTable — per shape class: how many shapes the final course file holds, and, when the file records a cleanup, how many it removed.

import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";

/** `unowned` is absent when the facts come from a saved summary (it does not record it): that line is then left out. */
export default function FinalTable({ final }: { final: Pick<NonNullable<CourseDetailResponse["final"]>, "counts" | "cleanup"> & { unowned?: number } }) {
  const { cleanup } = final;
  const cut = cleanup?.cut;
  const heads = ["Shape", "In final course", ...(cleanup ? [`Removed (beyond ${cleanup.limitM} m)`] : []), ...(cut ? [`Cut at ${cleanup?.limitM} m`] : [])];
  const classes = [...new Set([...Object.keys(final.counts), ...Object.keys(cleanup?.dropped ?? {}), ...Object.keys(cut ?? {})])].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const kept = classes.reduce((t, c) => t + (final.counts[c] ?? 0), 0);
  const removed = classes.reduce((t, c) => t + (cleanup?.dropped[c] ?? 0), 0);
  const cutTotal = classes.reduce((t, c) => t + (cut?.[c] ?? 0), 0);
  const sum = (r?: Record<string, number>) => Object.values(r ?? {}).reduce((t, n) => t + n, 0);
  const added = sum(cleanup?.added);
  const keptWhole = sum(cleanup?.keptWhole);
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
                {cut && <td className="px-2 py-1 tabular-nums">{cut[cls] ?? 0}</td>}
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-2 py-1">Total</td>
              <td className="px-2 py-1 tabular-nums">{kept}</td>
              {cleanup && <td className="px-2 py-1 tabular-nums">{removed}</td>}
              {cut && <td className="px-2 py-1 tabular-nums">{cutTotal}</td>}
            </tr>
          </tbody>
        </table>
      </div>
      {final.unowned !== undefined && <p className="text-[11px] text-muted-foreground">Shapes no hole lists: {final.unowned}</p>}
      {cleanup ? <p className="text-[11px] text-muted-foreground">Trees cut at the line: {cleanup.treesCut}</p> : <p className="text-[11px] text-muted-foreground">No cleanup record (built by older code).</p>}
      {added > 0 && <p className="text-[11px] text-muted-foreground">Extra pieces from a split: {added}</p>}
      {keptWhole > 0 && <p className="text-[11px] text-muted-foreground">Kept whole beyond the limit (a hole&apos;s only tee or green): {keptWhole}</p>}
      {cut && cleanup?.floorM2 !== undefined && <p className="text-[11px] text-muted-foreground">Smallest cut piece kept: {cleanup.floorM2} m²</p>}
    </section>
  );
}
