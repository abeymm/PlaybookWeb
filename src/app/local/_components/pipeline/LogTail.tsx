"use client";

// LogTail — the last part of one attempt log. Mount it only while the log is open.
// poll=true refreshes every 3 s; poll=false fetches once.

import { useEffect, useRef } from "react";
import type { LogResponse } from "@/lib/localflow/pipeline/types";
import { usePolling } from "./usePolling";

const LOG_POLL_MS = 3000;

export default function LogTail({ runId, courseKey, poll }: { runId: string; courseKey: string; poll: boolean }) {
  const url = `/local/api/pipeline/log?run=${encodeURIComponent(runId)}&key=${encodeURIComponent(courseKey)}`;
  const { data, error } = usePolling<LogResponse>(url, poll ? LOG_POLL_MS : null);
  const preRef = useRef<HTMLPreElement>(null);
  const tail = data?.tail ?? null;

  useEffect(() => {
    const el = preRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [tail]);

  if (!data) {
    return <div className="mt-2 text-xs text-muted-foreground">{error ? `Log failed: ${error.message}` : "Loading log…"}</div>;
  }
  if (tail === null) {
    return <div className="mt-2 text-xs text-muted-foreground">{data.note ?? "No log available."}</div>;
  }
  return (
    <div className="mt-2">
      <pre ref={preRef} className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded border border-border bg-muted/40 p-2 text-[11px] leading-snug">
        {tail}
      </pre>
      {error && <div className="mt-1 text-[11px] text-muted-foreground">last update failed: {error.message}</div>}
    </div>
  );
}
