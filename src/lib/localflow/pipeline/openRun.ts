// openRun.ts — the run the pipeline board shows now (client-safe). The board sets it; the /local header link reads it.

let openRun: string | null = null;
const listeners = new Set<() => void>();

export function getOpenRun(): string | null {
  return openRun;
}

export function setOpenRun(id: string | null): void {
  if (id === openRun) return;
  openRun = id;
  listeners.forEach((l) => l());
}

export function subscribeOpenRun(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
