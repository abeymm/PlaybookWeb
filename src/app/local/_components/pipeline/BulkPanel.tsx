"use client";

// BulkPanel — the preview and the result of "Add all that match…" (the dialog owns the state and the requests).

import { addLabel, bulkPreviewLines, bulkResultLines, sampleMoreLine, sampleRowText } from "@/lib/localflow/pipeline/addText";
import type { BulkResponse } from "@/lib/localflow/pipeline/types";

const BUTTON = "rounded border border-border px-3 py-1 disabled:opacity-60";

export function BulkPreview({ p, disabled, onAdd, onBack }: { p: BulkResponse; disabled: boolean; onAdd: () => void; onBack: () => void }) {
  const more = sampleMoreLine(p.add, p.sample.length);
  return (
    <div className="flex flex-col gap-2">
      {bulkPreviewLines(p).map((t) => <p key={t} className="break-words">{t}</p>)}
      {p.sample.length > 0 && (
        <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto text-xs">
          {p.sample.map((c) => <li key={c.key} className={`min-w-0 break-words ${c.name === null ? "text-muted-foreground" : ""}`}>{sampleRowText(c)}</li>)}
          {more && <li className="text-muted-foreground">{more}</li>}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" disabled={disabled} onClick={onBack} className={BUTTON}>Back</button>
        {p.add > 0 && <button type="button" disabled={disabled} onClick={onAdd} className={BUTTON}>{addLabel(p.add)}</button>}
      </div>
    </div>
  );
}

export function BulkResult({ r }: { r: BulkResponse }) {
  return (
    <div className="flex flex-col gap-2">
      {bulkResultLines(r).map((t) => <p key={t} className="break-words">{t}</p>)}
    </div>
  );
}
