"use client";

// RerunButton — "Run again…" in the course page header; shown only when the course response says a run again may be offered.

import { useState } from "react";
import type { CourseDetailResponse } from "@/lib/localflow/pipeline/types";
import { UPLOAD_RETRY_NOTE } from "@/lib/localflow/pipeline/rerunText";
import RerunDialog from "./RerunDialog";

export default function RerunButton({ detail }: { detail: CourseDetailResponse }) {
  const [open, setOpen] = useState(false);
  if (detail.rerun && detail.rerun.stages.length === 0 && detail.rerun.reason) return <span className="text-xs text-muted-foreground">{detail.rerun.reason}</span>;
  if (!detail.rerun || detail.rerun.stages.length === 0) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded border border-border px-2 py-0.5 text-xs">Run again…</button>
      {detail.rerun.uploadRetry && <span className="text-xs text-muted-foreground">{UPLOAD_RETRY_NOTE}</span>}
      {open && <RerunDialog runId={detail.run.id} courseKey={detail.key} courseName={detail.name} stages={detail.rerun.stages} onClose={() => setOpen(false)} />}
    </>
  );
}
