"use client";

// useHoleData — fetch one hole's shapes when the shown hole (or run, key, attempt) changes. Never on a board poll
// unless the last fetch failed: then it tries again on each later board poll (`pollStamp`) until one succeeds.
// Keeps the previous shapes while a new hole is loading or not ready (404) and ignores late replies.

import { useEffect, useRef, useState } from "react";
import { holeFetchKey, nextFailedTick } from "@/lib/localflow/pipeline/holemap";
import type { HoleResponse } from "@/lib/localflow/pipeline/types";

interface Failure {
  /** The shown hole that failed. */
  n: number;
  /** The board poll stamp when it failed. */
  stamp: string;
  /** The retry tick the failed fetch used (null for the first try). */
  tried: string | null;
}

interface State {
  scope: string;
  hole: HoleResponse | null;
  failure: Failure | null;
}

export function useHoleData(
  runId: string,
  key: string,
  attempt: number,
  n: number | null,
  pollStamp: string,
): { hole: HoleResponse | null; notReady: boolean } {
  const scope = `${runId}|${key}|${attempt}`;
  const [state, setState] = useState<State>({ scope, hole: null, failure: null });
  const current = state.scope === scope;
  const failure = current && n !== null && state.failure?.n === n ? state.failure : null;
  const failedTick = nextFailedTick(failure, pollStamp);
  const fetchKey = n === null ? null : holeFetchKey({ run: runId, key, attempt, n, failedTick });
  // The base key of the last successful fetch. A success drops `failedTick` back to null, which changes `fetchKey`
  // once more; this ref stops that from fetching the same hole again.
  const loadedBase = useRef<string | null>(null);

  useEffect(() => {
    if (n === null || fetchKey === null) return;
    const baseKey = holeFetchKey({ run: runId, key, attempt, n, failedTick: null });
    if (loadedBase.current === baseKey) return;
    let cancelled = false;
    const url = `/local/api/pipeline/hole?run=${encodeURIComponent(runId)}&key=${encodeURIComponent(key)}&n=${n}`;
    fetch(url, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return (await r.json()) as HoleResponse;
      })
      .then((hole) => {
        if (cancelled) return;
        loadedBase.current = baseKey;
        setState({ scope, hole, failure: null });
      })
      .catch(() => {
        if (cancelled) return;
        loadedBase.current = null;
        setState((s) => ({ scope, hole: s.scope === scope ? s.hole : null, failure: { n, stamp: pollStamp, tried: failedTick } }));
      });
    return () => {
      cancelled = true;
    };
    // `fetchKey` is the whole trigger; the other values are read only to build the request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);

  return { hole: current ? state.hole : null, notReady: failure !== null };
}
