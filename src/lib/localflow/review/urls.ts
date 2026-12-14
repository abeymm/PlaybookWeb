// urls.ts — the one place review page and API URLs are built (client-safe, no fs). A run id is added as ?run=<id>
// only when given; dropping it would silently read or write the LOCAL_REVIEW_RUN_ROOT folder instead.

import { isValidRunId } from "../pipeline/runId";

const runQuery = (run?: string): string => (run === undefined ? "" : `?run=${encodeURIComponent(run)}`);

/** The queue page. */
export const reviewQueuePage = (run?: string): string => `/local/review${runQuery(run)}`;
/** One course's review page. */
export const reviewCoursePage = (key: string, run?: string): string => `/local/review/${encodeURIComponent(key)}${runQuery(run)}`;
/** The queue API. */
export const reviewApiQueue = (run?: string): string => `/local/api/review/queue${runQuery(run)}`;
/** One course's API; `sub` is a sub-path such as "/overrides" or "/layer/aerial". */
export const reviewApiCourse = (key: string, run?: string, sub = ""): string => `/local/api/review/course/${encodeURIComponent(key)}${sub}${runQuery(run)}`;

/**
 * The header "Review queue" link. On the console board the run is the one the board shows (`shownRun`), else the address run;
 * on a console course page or a review page it is the address run; anywhere else, or with no valid run, the plain link.
 */
export function headerReviewQueueHref(pathname: string | null, urlRun: string | null, shownRun: string | null): string {
  const valid = (r: string | null): string | undefined => (isValidRunId(r) ? r : undefined);
  if (pathname === "/local/pipeline") return reviewQueuePage(valid(shownRun) ?? valid(urlRun));
  const addressOnly =
    pathname !== null && (pathname.startsWith("/local/pipeline/") || pathname === "/local/review" || pathname.startsWith("/local/review/"));
  return addressOnly ? reviewQueuePage(valid(urlRun)) : reviewQueuePage();
}

/** The line a review page shows near its heading: the run, or that the fixed review folder is read. */
export const reviewRunLabel = (run?: string): string => (run === undefined ? "Run: none chosen. This page reads the fixed review folder." : `Run: ${run}`);

/** The text shown when the course load fails: a missing review pack gets a plain sentence (the server text holds a disk path). */
export function courseLoadMessage(status: number, serverText: string | undefined): string {
  if (status === 404 && serverText !== "no such run") return "This course has no review pack, so there is nothing to review here.";
  return serverText ?? `HTTP ${status}`;
}
