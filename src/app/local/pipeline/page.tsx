import { Suspense } from "react";
import PipelineBoard from "../_components/pipeline/PipelineBoard";

export default function LocalPipelinePage() {
  return (
    <Suspense fallback={<div data-fluid className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <PipelineBoard />
    </Suspense>
  );
}
