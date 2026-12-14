// runId.ts — the run id shape check, client-safe (no node imports). paths.ts re-exports it.

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/** True for a run id: 1 or 2 plain folder names joined by "/", no "..". */
export function isValidRunId(id: unknown): id is string {
  if (typeof id !== "string") return false;
  const parts = id.split("/");
  return parts.length >= 1 && parts.length <= 2 && parts.every((p) => SEGMENT.test(p) && !p.includes(".."));
}
