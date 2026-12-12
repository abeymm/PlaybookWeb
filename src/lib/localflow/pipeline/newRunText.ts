// newRunText.ts — pure: the plain sentences and prefills of the "New run" dialog. Client-safe.

import type { NewRunPlan, RunListEntry } from "./types";

export const NO_TEMPLATE_TEXT = "No run with a usable start record exists yet, so there are no settings to copy.";
export const RETRY_TEXT = "A half-made folder from an earlier try exists and will be used.";
const NOT_COPIED = { limit: "Not copied: the course limit", shards: "Not copied: the shard filter" } as const;

/** The lines of a check, in the order the dialog shows them. */
export function planLines(p: NewRunPlan): string[] {
  return [
    `New run: ${p.run}`,
    `Steps: ${p.steps.join(", ")}`,
    `Workers: ${p.workers}`,
    ...(p.timeoutMin === null ? [] : [`Time limit per course: ${p.timeoutMin} minutes`]),
    ...(p.pictureYear === null ? [] : [`Picture year: ${p.pictureYear} (fixed for this run)`]),
    ...p.notCopied.map((n) => NOT_COPIED[n]),
    ...(p.freeGiB === null ? [] : [`Free disk: ${p.freeGiB} GiB`]),
    ...(p.retry ? [RETRY_TEXT] : []),
  ];
}

/** The folder a new run starts with: the first segment of a two-segment template id, else empty. */
export const folderPrefill = (templateId: string): string => (templateId.includes("/") ? templateId.split("/")[0] : "");

/** The run the dialog copies from at first: the open run when usable, else the first usable run, else null. */
export function defaultTemplate(runs: RunListEntry[], open: string | null): string | null {
  return runs.find((r) => r.id === open && r.canCopy)?.id ?? runs.find((r) => r.canCopy)?.id ?? null;
}
