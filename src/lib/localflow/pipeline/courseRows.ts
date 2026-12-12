// courseRows.ts — pure: one row per course of a run, one state each, derived from the lanes `buildBoard` already made.
// The lanes do not overlap (a marker wins, then pending, then the newest ledger row), so precedence is already settled;
// the only new rows are work list keys that are in no lane (`notInThisStart`). No vendor id is read or returned.

import { isValidCourseKey } from "@/lib/localflow/config";
import type { Board } from "./lanes";
import { safeToken } from "./redact";
import type { CourseRow, CourseStatus } from "./types";
import type { WorklistEntry } from "./worklist";

const BLANK = { detail: null, attempt: null, endedAt: null, seconds: null, position: null, mayRetry: false, retryOnResume: false, priorAttempts: 0, priorInterrupted: false, worklistClass: null, rerunFrom: null } as const;

function completedStatus(status: string, interrupted: boolean): CourseStatus {
  if (status === "ok") return "done";
  if (interrupted) return "cutOff";
  if (status === "failed") return "failed";
  return status === "skipped" ? "skipped" : "other";
}

/** Rows in order: running, pending by position, work-list leftovers in list order, then completed as the lane orders them. */
export function buildCourseRows(
  lanes: Pick<Board, "pending" | "current" | "completed">,
  worklist: Map<string, WorklistEntry>,
  nameOf: (key: string) => string | null
): CourseRow[] {
  const running: CourseRow[] = lanes.current.map((c) => ({
    ...BLANK, key: c.key, name: c.name, state: c.state, status: "running", attempt: c.attempt, seconds: c.elapsedSeconds, thisStart: true,
  }));
  const pending: CourseRow[] = (lanes.pending ?? []).map((p) => ({
    ...BLANK, key: p.key, name: p.name, state: p.state, status: "pending", detail: p.lastPriorFailureClass, position: p.position, thisStart: true,
    priorAttempts: p.priorAttempts, priorInterrupted: p.lastPriorInterrupted,
  }));
  const completed: CourseRow[] = lanes.completed.map((c) => {
    const status = completedStatus(c.status, c.interrupted);
    return {
      ...BLANK, key: c.key, name: c.name, state: c.state, status, attempt: c.attempt, endedAt: c.endedAt, seconds: c.seconds, thisStart: c.thisStart,
      mayRetry: c.mayRetry, retryOnResume: c.retryOnResume, rerunFrom: c.rerunFrom ?? null,
      detail: status === "failed" || status === "skipped" ? c.failureClass : status === "other" ? c.status : null,
    };
  });
  const seen = new Set([...running, ...pending, ...completed].map((r) => r.key));
  const leftovers: CourseRow[] = [...worklist]
    .filter(([key]) => !seen.has(key) && isValidCourseKey(key))
    .map(([key, e]) => ({ ...BLANK, key, name: nameOf(key), state: e.state, status: "notInThisStart", thisStart: false, worklistClass: safeToken(e.class) }));
  return [...running, ...pending, ...leftovers, ...completed];
}
