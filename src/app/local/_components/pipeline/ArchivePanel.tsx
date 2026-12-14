// ArchivePanel — what the course page says about the upload: the panel for a course whose local files were removed (with the facts the
// driver saved, which survive), and the lines for a course that still has its files (its upload facts and the upload notes).

import Link from "next/link";
import { existsDifferentText, heldHeading, heldLines, removedPanelText, REVIEW_ELSEWHERE_LINE, sourceLines, uploadFacts, uploadNotes } from "@/lib/localflow/pipeline/archiveText";
import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";
import FinalTable from "./FinalTable";
import QcSection from "./QcSection";

const NO_PICK = () => undefined;

/** One line for an uploaded course whose local files are still here; null otherwise. */
export function UploadLine({ detail }: { detail: CourseDetailResponse }) {
  const a = detail.archive;
  if (!a || a.local !== "present") return null;
  const uploaded = a.upload === "uploaded" || a.upload === "changed";
  const facts = uploadFacts(a);
  const state = a.upload === "changed" ? "Changed since upload" : a.keptForReview ? "Uploaded · kept for review" : "Uploaded";
  const notes = uploadNotes(a);
  const different = existsDifferentText(a, detail.key);
  const held = heldLines(a);
  if (!uploaded && notes.length === 0 && different === null && held.length === 0) return null;
  return (
    <>
      {a.held && (
        <section className="flex min-w-0 flex-col gap-1 rounded border border-border bg-card p-3 text-sm" aria-label="Held for review">
          <p className="font-medium">{heldHeading(a.held)}</p>
          {held.map((l) => <p key={l}>{l}</p>)}
          {a.held.why === "needs-review" && (detail.run.reviewLinkable
            ? <Link href={`/local/review/${encodeURIComponent(detail.key)}`} className="text-xs underline">Open the review page</Link>
            : <p className="text-xs text-muted-foreground">{REVIEW_ELSEWHERE_LINE}</p>)}
        </section>
      )}
      {uploaded && <p className="text-xs text-muted-foreground">{state}{facts === "" ? "" : ` · ${facts}`}</p>}
      {notes.map((n) => <p key={n} className="text-xs text-muted-foreground">{n}</p>)}
      {different && (
        <section className="flex min-w-0 flex-col gap-1 rounded border border-border bg-card p-3 text-sm" aria-label="Files already in the archive">
          <p>{different.intro}</p>
          {different.names.length > 0 && (
            <ul className="flex flex-col gap-0.5 text-xs">
              {different.names.map((n) => <li key={n} className="break-all">{n}</li>)}
              {different.more && <li>{different.more}</li>}
            </ul>
          )}
          <p>{different.instruction}</p>
          <p className="break-all text-xs text-muted-foreground">{different.where}</p>
        </section>
      )}
    </>
  );
}

/** The panel and the saved facts of a course whose local files were removed after upload. */
export default function RemovedCourse({ detail }: { detail: CourseDetailResponse }) {
  const { archive, summary } = detail;
  if (!archive) return null;
  const codes = Object.entries(summary?.perCode ?? {});
  const sources = summary ? sourceLines(summary.sources) : [];
  const facts = uploadFacts(archive);
  const notes = uploadNotes(archive);
  const hasCounts = summary !== null && summary !== undefined && Object.keys(summary.featureCounts).length > 0;
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="rounded border border-border bg-card p-3 text-sm">{removedPanelText(archive.pushedAt)}</p>
      <div className="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          {summary ? (
            <QcSection qc={{ verdict: summary.verdict, perTier: summary.perTier, findings: [], findingsTotal: 0 }} built={[]} onPick={NO_PICK} />
          ) : (
            <p className="text-xs text-muted-foreground">No saved facts for this course.</p>
          )}
          {codes.length > 0 && (
            <section className="flex min-w-0 flex-col gap-1" aria-label="Finding codes">
              <h2 className="text-sm font-semibold">Finding codes</h2>
              <ul className="flex flex-col gap-0.5 text-xs">
                {codes.map(([code, n]) => <li key={code} className="break-words">{code} · {n}</li>)}
              </ul>
            </section>
          )}
          {summary?.holes != null && <p className="text-xs text-muted-foreground">Holes: {summary.holes}</p>}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {summary && (hasCounts || summary.relevance !== null) && <FinalTable final={{ counts: summary.featureCounts, cleanup: summary.relevance }} />}
          {sources.length > 0 && (
            <section className="flex min-w-0 flex-col gap-1" aria-label="Sources">
              <h2 className="text-sm font-semibold">Sources</h2>
              <ul className="flex flex-col gap-0.5 text-xs">{sources.map((s) => <li key={s}>{s}</li>)}</ul>
            </section>
          )}
          {(facts !== "" || notes.length > 0) && (
            <section className="flex min-w-0 flex-col gap-1" aria-label="Upload">
              <h2 className="text-sm font-semibold">Upload</h2>
              {facts !== "" && <p className="break-words text-xs">{facts}</p>}
              {notes.map((n) => <p key={n} className="break-words text-xs">{n}</p>)}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
