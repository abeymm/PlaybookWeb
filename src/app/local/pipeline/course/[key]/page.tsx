import { Suspense } from "react";
import CourseDetail from "../../../_components/pipeline/CourseDetail";

export default async function LocalPipelineCoursePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return (
    <Suspense fallback={<div data-fluid className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <CourseDetail courseKey={key} />
    </Suspense>
  );
}
