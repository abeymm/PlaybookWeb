"use client";

// Elapsed — time since a start, ticking every second while `ticking` is true (else shows `fallback` seconds).

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/localflow/pipeline/format";

export default function Elapsed({ startedAt, fallback, ticking }: { startedAt: string; fallback: number; ticking: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [ticking]);
  const start = Date.parse(startedAt);
  const seconds = ticking && !Number.isNaN(start) ? (now - start) / 1000 : fallback;
  return <span className="tabular-nums">{formatDuration(seconds)}</span>;
}
