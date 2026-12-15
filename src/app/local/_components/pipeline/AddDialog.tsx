"use client";

// AddDialog — "Add courses": search the course database by name and/or state, tick up to 10 (or "Add all that match…", up to 500), add them to the run's work list.
// The console only asks the Python work list tool (through the worklist route); it never writes the list itself.
// Same look and focus rules as StartDialog: a fixed overlay, Esc and Cancel close it (not while adding), focus returns to the opener.

import { useEffect, useId, useRef, useState } from "react";
import { ADD_ALL_LABEL, ADDING_TEXT, addedRowText, addLabel, BULK_WAIT_TEXT, DEGRADED_TEXT, filterProblem, flagsText, MAX_PICK, NO_COURSE_FOUND, resultLines, showingText, UP_TO } from "@/lib/localflow/pipeline/addText";
import type { AddedCourse, AddResponse, BulkResponse, SearchCourse, SearchResponse } from "@/lib/localflow/pipeline/types";
import { BulkPreview, BulkResult } from "./BulkPanel";
import { postWorklistBody } from "./controlApi";
import type { ControlFailure } from "./RunControlBar";

function SearchRow({ c, ticked, onTick }: { c: SearchCourse; ticked: boolean; onTick: () => void }) {
  return (
    <li className="flex min-w-0 flex-wrap items-baseline gap-x-2 break-words">
      {c.inList ? <span className="w-4 shrink-0" aria-hidden /> : <input type="checkbox" checked={ticked} onChange={onTick} aria-label={c.name ?? "Name not known"} className="shrink-0 self-center" />}
      <span className={c.name === null ? "text-muted-foreground" : ""}>{c.name ?? "Name not known"}</span>
      {c.place && <span className="text-muted-foreground">{c.place}</span>}
      {c.holes !== null && <span className="text-muted-foreground">{c.holes} holes</span>}
      {c.inList && <span className="rounded border border-border px-1 text-[10px] text-muted-foreground">in the list</span>}
    </li>
  );
}

function AddedRow({ c }: { c: AddedCourse }) {
  const flags = flagsText(c.flags);
  return (
    <li className="min-w-0 break-words">
      <span className={c.name === null ? "text-muted-foreground" : ""}>{addedRowText(c)}</span>
      {c.cls === "RUN-degraded" && (
        <span className="ml-2 text-xs text-amber-700 dark:text-amber-300">
          {DEGRADED_TEXT}
          {flags && <span className="ml-1 text-[10px]">{flags}</span>}
        </span>
      )}
    </li>
  );
}

function ErrorBox({ failure }: { failure: ControlFailure }) {
  return (
    <div role="alert" className="min-w-0 break-words rounded border border-red-400 bg-red-50 p-2 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
      <div>{failure.error}</div>
      {failure.detail && <pre className="mt-1 max-w-full whitespace-pre-wrap break-words text-[11px]">{failure.detail}</pre>}
    </div>
  );
}

function Result({ r, names }: { r: AddResponse; names: ReadonlyMap<string, string | null> }) {
  const [head, ...rest] = resultLines(r, names);
  return (
    <div className="flex flex-col gap-2">
      <p>{head.text}</p>
      {r.added.length > 0 && <ul className="flex max-h-48 flex-col gap-0.5 overflow-y-auto text-xs">{r.added.map((c) => <AddedRow key={c.key} c={c} />)}</ul>}
      {rest.map((l) => (
        <p key={l.text} className="break-words">
          {l.text}
          {l.small && <span className="ml-1 text-[10px] text-muted-foreground">{l.small}</span>}
        </p>
      ))}
    </div>
  );
}

export default function AddDialog({ runId, onAdded, onClose }: { runId: string; onAdded: () => void; onClose: () => void }) {
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const openerRef = useRef<Element | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const addingRef = useRef(false);
  const [query, setQuery] = useState("");
  const [state, setState] = useState("");
  const [found, setFound] = useState<SearchResponse | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [full, setFull] = useState(false);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [result, setResult] = useState<AddResponse | null>(null);
  const [failure, setFailure] = useState<{ what: "search" | "add" | "bulk"; f: ControlFailure } | null>(null);
  // The filter the shown search used (the inputs may be edited after it), the bulk preview step and the bulk result.
  const [shown, setShown] = useState<{ query?: string; state?: string } | null>(null);
  const [bulk, setBulk] = useState<"checking" | "adding" | BulkResponse | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkResponse | null>(null);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    openerRef.current = document.activeElement;
    inputRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return void (addingRef.current || closeRef.current());
      if (e.key !== "Tab") return;
      const items = dialogRef.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled)");
      if (!items || items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || !dialogRef.current?.contains(at))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (openerRef.current instanceof HTMLElement) openerRef.current.focus();
    };
  }, []);

  const filter = { ...(query.trim() === "" ? {} : { query: query.trim() }), ...(state === "" ? {} : { state }) };
  const problem = filterProblem(filter.query, filter.state);
  const search = async () => {
    if (problem !== null || searching || adding || bulk !== null) return;
    setSearching(true);
    setFailure(null);
    const r = await postWorklistBody({ run: runId, action: "search", ...filter });
    setSearching(false);
    if (!r.ok) return setFailure({ what: "search", f: r.failure });
    setShown(filter);
    setFound(r.body as SearchResponse);
    setTicked(new Set()); // a new search clears the ticks
    setFull(false);
  };

  const add = async () => {
    if (ticked.size === 0 || addingRef.current) return;
    addingRef.current = true;
    setAdding(true);
    setFailure(null);
    const r = await postWorklistBody({ run: runId, action: "add", keys: [...ticked] });
    addingRef.current = false;
    setAdding(false);
    if (!r.ok) {
      onAdded(); // a failed add may still have written: refetch the board
      return setFailure({ what: "add", f: r.failure });
    }
    setResult(r.body as AddResponse);
    onAdded();
  };

  const planBulk = async () => {
    if (shown === null || addingRef.current) return;
    addingRef.current = true;
    setBulk("checking");
    setFailure(null);
    const r = await postWorklistBody({ run: runId, action: "bulkPlan", ...shown });
    addingRef.current = false;
    if (!r.ok) {
      setBulk(null);
      return setFailure({ what: "bulk", f: r.failure });
    }
    setBulk(r.body as BulkResponse);
  };

  const addBulk = async () => {
    if (shown === null || typeof bulk !== "object" || bulk === null || addingRef.current) return;
    addingRef.current = true;
    const { confirm } = bulk;
    setBulk("adding");
    setFailure(null);
    const r = await postWorklistBody({ run: runId, action: "bulkAdd", ...shown, confirm });
    addingRef.current = false;
    setBulk(null);
    if (!r.ok) {
      onAdded(); // a failed add may still have written: refetch the board
      return setFailure({ what: "bulk", f: r.failure });
    }
    setBulkResult(r.body as BulkResponse);
    onAdded();
  };

  const tick = (key: string) => {
    const next = new Set(ticked);
    if (next.delete(key)) setFull(false);
    else if (next.size >= MAX_PICK) return setFull(true);
    else next.add(key);
    setTicked(next);
  };

  const cut = found ? showingText(found.courses.length, found.total) : null;
  const working = adding || bulk === "checking" || bulk === "adding";
  const busy = searching || working;
  const preview = typeof bulk === "object" && bulk !== null ? bulk : null;
  const listShown = result === null && bulkResult === null && preview === null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-full w-[calc(100vw-1rem)] max-w-md min-w-0 flex-col gap-3 overflow-y-auto rounded border border-border bg-card p-4 text-sm shadow-lg">
        <h2 id={titleId} className="text-base font-semibold">Add courses</h2>
        {result === null && bulkResult === null && preview === null && (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
            <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} disabled={working} placeholder="Club, course or city" aria-label="Club, course or city" className="min-w-0 flex-1 rounded border border-border bg-background px-2 py-1" />
            <input value={state} onChange={(e) => setState(e.target.value.toUpperCase().slice(0, 2))} disabled={working} placeholder="State" aria-label="State (optional)" className="w-16 rounded border border-border bg-background px-2 py-1" />
            <button type="submit" disabled={problem !== null || busy} className="rounded border border-border px-3 py-1 disabled:opacity-60">{searching ? "Searching…" : "Search"}</button>
          </form>
        )}
        {listShown && found && (
          <>
            {found.courses.length === 0 && <p>{NO_COURSE_FOUND}</p>}
            {found.courses.length > 0 && (
              <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto text-xs">
                {found.courses.map((c) => <SearchRow key={c.key} c={c} ticked={ticked.has(c.key)} onTick={() => tick(c.key)} />)}
              </ul>
            )}
            {cut && <p className="text-xs text-muted-foreground">{cut}</p>}
            {full && <p className="text-xs text-amber-700 dark:text-amber-300">{UP_TO}</p>}
            {found.total > 0 && <button type="button" disabled={busy} onClick={() => void planBulk()} className="self-start rounded border border-border px-3 py-1 disabled:opacity-60">{ADD_ALL_LABEL}</button>}
          </>
        )}
        {bulk === "checking" && <p className="text-muted-foreground">{BULK_WAIT_TEXT}</p>}
        {(adding || bulk === "adding") && <p className="text-muted-foreground">{ADDING_TEXT}</p>}
        {preview && <BulkPreview p={preview} disabled={working} onAdd={() => void addBulk()} onBack={() => setBulk(null)} />}
        {bulkResult && <BulkResult r={bulkResult} />}
        {result && <Result r={result} names={new Map((found?.courses ?? []).map((c) => [c.key, c.name]))} />}
        {failure && <ErrorBox failure={failure.f} />}
        <div className="flex flex-wrap justify-end gap-2">
          {result === null && bulkResult === null && <button type="button" disabled={working} onClick={onClose} className="rounded border border-border px-3 py-1 disabled:opacity-60">Cancel</button>}
          {failure && <button type="button" disabled={busy} onClick={() => void (failure.what === "search" ? search() : failure.what === "add" ? add() : setFailure(null))} className="rounded border border-border px-3 py-1 disabled:opacity-60">Try again</button>}
          {listShown && <button type="button" disabled={ticked.size === 0 || working} onClick={() => void add()} className="rounded border border-border px-3 py-1 disabled:opacity-60">{addLabel(ticked.size)}</button>}
          {(result || bulkResult) && <button type="button" onClick={onClose} className="rounded border border-border px-3 py-1">Done</button>}
        </div>
      </div>
    </div>
  );
}
