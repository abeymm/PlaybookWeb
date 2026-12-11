"use client";

// usePolling — GET a same-origin JSON url now and then. Keeps the last good data when a poll fails,
// never overlaps two requests, and pauses while the tab is hidden. intervalMs null = fetch once.
// refetch() fetches again at once.

import { useCallback, useEffect, useState } from "react";

export interface PollError {
  message: string;
  status: number | null;
}

interface PollState<T> {
  url: string | null;
  data: T | null;
  error: PollError | null;
}

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url, { cache: "no-store" });
  const j: unknown = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = j && typeof j === "object" && "error" in j ? String((j as { error: unknown }).error) : `HTTP ${r.status}`;
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return j as T;
}

function toPollError(e: unknown): PollError {
  const status = e instanceof Error && "status" in e && typeof e.status === "number" ? e.status : null;
  return { message: e instanceof Error ? e.message : String(e), status };
}

export type Interval<T> = number | null | ((data: T | null) => number);

export function usePolling<T>(
  url: string | null,
  interval: Interval<T>
): { data: T | null; error: PollError | null; refetch: () => void } {
  const [nonce, setNonce] = useState(0);
  const refetch = useCallback(() => setNonce((n) => n + 1), []);
  const [state, setState] = useState<PollState<T>>({ url: null, data: null, error: null });
  const current = state.url === url;
  const data = current ? state.data : null;
  const intervalMs = typeof interval === "function" ? interval(data) : interval;

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    let inFlight = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const tick = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const data = await getJson<T>(url);
        if (!cancelled) setState({ url, data, error: null });
      } catch (e) {
        if (!cancelled) setState((s) => ({ url, data: s.url === url ? s.data : null, error: toPollError(e) }));
      } finally {
        inFlight = false;
      }
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const start = () => {
      if (intervalMs !== null && timer === null) timer = setInterval(() => void tick(), intervalMs);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        stop();
      } else {
        void tick();
        start();
      }
    };

    void tick();
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [url, intervalMs, nonce]);

  return { data, error: current ? state.error : null, refetch };
}
