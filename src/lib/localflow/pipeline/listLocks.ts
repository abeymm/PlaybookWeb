// listLocks.ts — SERVER-ONLY: which work list files (by real path) have a start or an add in flight, so the two exclude each other.
// One set per server process (kept on globalThis so a reloaded module still sees it).

export const STARTING = "A start is in progress for this list. Try again in a moment.";
export const ADDING = "Courses are being added to this list. Try again when the add has finished.";
export const ADD_BUSY = "Courses are already being added to this list.";

interface Held {
  starts: Map<string, number>;
  adds: Set<string>;
}

function held(): Held {
  const g = globalThis as { __pipelineListLocks?: Held };
  return (g.__pipelineListLocks ??= { starts: new Map(), adds: new Set() });
}

export const addInProgress = (list: string): boolean => held().adds.has(list);
export const startInProgress = (list: string): boolean => (held().starts.get(list) ?? 0) > 0;

/** Mark a start or resume on this list; returns the release function (call it once, in finally). */
export function beginStart(list: string): () => void {
  const m = held().starts;
  m.set(list, (m.get(list) ?? 0) + 1);
  return () => {
    const n = (m.get(list) ?? 1) - 1;
    if (n <= 0) m.delete(list);
    else m.set(list, n);
  };
}

/** Mark an add on this list; returns the release function. The caller has checked addInProgress first. */
export function beginAdd(list: string): () => void {
  held().adds.add(list);
  return () => void held().adds.delete(list);
}
