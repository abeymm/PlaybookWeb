import { notFound } from "next/navigation";
import { isValidCourseKey } from "@/lib/localflow/config";
import ReviewApp from "../../_components/review/ReviewApp";

// Server wrapper: an invalid key shape 404s before any client code or API call (the handlers re-validate).
export default async function LocalReviewCoursePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const courseKey = decodeURIComponent(key);
  if (!isValidCourseKey(courseKey)) notFound();
  return <ReviewApp courseKey={courseKey} />;
}
