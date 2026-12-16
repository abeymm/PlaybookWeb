"use client";

// NewRunButton — "New run…" beside the run picker; opens NewRunDialog.

import { useState } from "react";
import type { RunListEntry } from "@/lib/localflow/pipeline/types";
import NewRunDialog, { type DriveFact } from "./NewRunDialog";

export default function NewRunButton({ runs, openRun, uploadReady, drive, onCreated }: { runs: RunListEntry[]; openRun: string | null; uploadReady: boolean; drive: DriveFact; onCreated: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded border border-border px-2 py-0.5 text-xs">New run…</button>
      {open && (
        <NewRunDialog
          runs={runs}
          openRun={openRun}
          uploadReady={uploadReady}
          drive={drive}
          onClose={() => setOpen(false)}
          onCreated={(id) => {
            setOpen(false);
            onCreated(id);
          }}
        />
      )}
    </>
  );
}
