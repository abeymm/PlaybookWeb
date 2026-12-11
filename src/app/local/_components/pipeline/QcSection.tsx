// QcSection — the quality check of one course: verdict, count per tier, findings grouped by tier.

import { groupQcFindings } from "@/lib/localflow/pipeline/format";
import type { CourseQc, QcFindingRow } from "@/lib/localflow/pipeline/types";

function Finding({ f, built, onPick }: { f: QcFindingRow; built: number[]; onPick: (n: number) => void }) {
  const parts = [f.hole === null ? null : `hole ${f.hole}`, f.code, f.evidence].filter((p): p is string => p !== null);
  const text = parts.join(" · ");
  const hole = f.hole;
  if (hole !== null && built.includes(hole)) {
    return (
      <button type="button" onClick={() => onPick(hole)} className="max-w-full break-words text-left underline">
        {text}
      </button>
    );
  }
  return <span className="break-words">{text}</span>;
}

export default function QcSection({ qc, built, onPick }: { qc: CourseQc | null; built: number[]; onPick: (n: number) => void }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Quality check">
      <h2 className="text-sm font-semibold">Quality check</h2>
      {qc === null ? (
        <p className="text-xs text-muted-foreground">No quality-check file yet.</p>
      ) : (
        <>
          <p className="break-words text-xs">
            verdict: <span className="font-medium">{qc.verdict ?? "none"}</span>
            {Object.entries(qc.perTier).map(([tier, n]) => ` · ${tier} ${n}`)}
          </p>
          {qc.findingsTotal > qc.findings.length && (
            <p className="text-xs text-muted-foreground">showing {qc.findings.length} of {qc.findingsTotal}</p>
          )}
          {groupQcFindings(qc.findings).map((g, i) => (
            <div key={`${g.tier}-${i}`} className="flex min-w-0 flex-col gap-0.5">
              <h3 className="break-words text-xs font-medium">{g.tier} ({g.items.length})</h3>
              <ul className="flex flex-col gap-0.5 text-xs">
                {g.items.map((f, j) => (
                  <li key={j} className="min-w-0 break-words"><Finding f={f} built={built} onPick={onPick} /></li>
                ))}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
