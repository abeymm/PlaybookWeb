import { notFound } from "next/navigation";
import { isValidCourseKey } from "@/lib/localflow/config";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import ReviewApp from "../../_components/review/ReviewApp";

// Server wrapper: an invalid key or run id shape 404s before any client code or API call (the handlers re-validate).
export default async function LocalReviewCoursePage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ run?: string | string[] }> }) {
  const { key } = await params;
  const { run } = await searchParams;
  const courseKey = decodeURIComponent(key);
  if (!isValidCourseKey(courseKey)) notFound();
  if (run !== undefined && (typeof run !== "string" || !isValidRunId(run))) notFound();
  return <ReviewApp courseKey={courseKey} run={run} />;
}
