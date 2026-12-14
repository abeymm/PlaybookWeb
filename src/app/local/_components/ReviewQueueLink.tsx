"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { getOpenRun, subscribeOpenRun } from "@/lib/localflow/pipeline/openRun";
import { headerReviewQueueHref } from "@/lib/localflow/review/urls";

// The header "Review queue" link: follows the run the owner has open (see headerReviewQueueHref).
export default function ReviewQueueLink() {
  const pathname = usePathname();
  const urlRun = useSearchParams().get("run");
  const shownRun = useSyncExternalStore(subscribeOpenRun, getOpenRun, () => null);
  return (
    <Link href={headerReviewQueueHref(pathname, urlRun, shownRun)} className="text-xs underline">
      Review queue
    </Link>
  );
}
