import { notFound } from "next/navigation";
import { isValidRunId } from "@/lib/localflow/pipeline/paths";
import ReviewQueue from "../_components/review/ReviewQueue";

// Server wrapper: ?run=<run id> names a run the console lists; a bad id shape 404s (the API re-checks the listing).
export default async function LocalReviewPage({ searchParams }: { searchParams: Promise<{ run?: string | string[] }> }) {
  const { run } = await searchParams;
  if (run !== undefined && (typeof run !== "string" || !isValidRunId(run))) notFound();
  return <ReviewQueue run={run} />;
}
