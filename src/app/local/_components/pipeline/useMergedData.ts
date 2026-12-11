"use client";

// useCourseShapes — fetch one course-level view ("merged" or "final") once when `enabled` first becomes true for a run, course and
// that file's write time (`writtenAt`); one hook instance per view. Keeps the data across hole changes and ignores late replies. After a failed fetch it tries again
// on each later board poll (`pollStamp`) until one succeeds, as useHoleData does; after a success it never fetches the same
// run, course and `writtenAt` again.

import { useEffect, useRef, useState } from "react";
import { mergedFetchKey, nextFailedTick } from "@/lib/localflow/pipeline/holemap";
import type { FinalResponse, MergedResponse } from "@/lib/localflow/pipeline/types";

export type CourseView = "merged" | "final";
interface Shapes {
  merged: MergedResponse;
  final: FinalResponse;
}

interface Failure {
  /** The `writtenAt` that failed. */
  writtenAt: string;
  /** The board poll stamp when it failed. */
  stamp: string;
  /** The retry tick the failed fetch used (null for the first try). */
  tried: string | null;
}

interface State<T> {
  /** The run and course the data belongs to. */
  scope: string;
  data: T | null;
  failure: Failure | null;
}

export function useCourseShapes<V extends CourseView>(
  view: V,
  runId: string,
  key: string,
  enabled: boolean,
  writtenAt: string | null,
  pollStamp: string,
): { data: Shapes[V] | null; notReady: boolean } {
  const scope = `${runId}|${key}`;
  const [state, setState] = useState<State<Shapes[V]>>({ scope, data: null, failure: null });
  const current = state.scope === scope;
  const failure = current && writtenAt !== null && state.failure?.writtenAt === writtenAt ? state.failure : null;
  const failedTick = nextFailedTick(failure, pollStamp);
  const fetchKey = !enabled || writtenAt === null ? null : mergedFetchKey(runId, key, writtenAt, failedTick);
  // The base key of the last successful fetch: a success drops `failedTick` back to null, which changes `fetchKey` once
  // more; this ref stops that (and any later poll) from fetching the same file again.
  const loadedBase = useRef<string | null>(null);

  useEffect(() => {
    if (fetchKey === null || writtenAt === null) return;
    const baseKey = mergedFetchKey(runId, key, writtenAt);
    if (loadedBase.current === baseKey) return;
    let cancelled = false;
    fetch(`/local/api/pipeline/${view}?run=${encodeURIComponent(runId)}&key=${encodeURIComponent(key)}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as Shapes[V];
      })
      .then((data) => {
        if (cancelled) return;
        loadedBase.current = baseKey;
        setState({ scope, data, failure: null });
      })
      .catch(() => {
        if (cancelled) return;
        loadedBase.current = null;
        setState((s) => ({ scope, data: s.scope === scope ? s.data : null, failure: { writtenAt, stamp: pollStamp, tried: failedTick } }));
      });
    return () => {
      cancelled = true;
    };
    // `fetchKey` is the whole trigger; the other values are read only to build the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  return { data: current ? state.data : null, notReady: failure !== null };
}
