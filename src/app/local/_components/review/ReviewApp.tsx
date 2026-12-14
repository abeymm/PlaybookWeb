"use client";

// ReviewApp — /local/review/<key>: one flagged item at a time on the NAIP-true map (the admin CourseMap,
// extended with image overlays + candidate outlines). Keyboard first; every decision saves at once to
// <root>/overrides/<key>.json through PUT /local/api/review/course/<key>/overrides (the only write).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Chip } from "@/app/admin/_components/ui";
import CourseMap, { type MapPoint } from "@/app/admin/courses/[osmId]/_components/CourseMap";
import { holeFeatureGeos, toPolygonFC, centerlineFC, boundaryFC, holeBbox } from "@/app/admin/courses/[osmId]/_components/mapdata";
import { ACTIVE_CLASSES } from "@/lib/coursedata/featureTags";
import { closeRing, coordsToRing } from "@/lib/coursedata/geo";
import type { Coordinate, FeatureClass, OSMCourse } from "@/lib/coursedata/types";
import { cn } from "@/lib/utils";
import { buildOutlinesFC, candidateColor, itemBbox, vendorPointList } from "@/lib/localflow/review/mapdata";
import { aerialViews, badgeLabel, cycleView } from "@/lib/localflow/review/aerialYears";
import { isDecidable, isDecisionUsable } from "@/lib/localflow/review/parse";
import { sortItems } from "@/lib/localflow/review/queue";
import { courseLoadMessage, reviewApiCourse, reviewApiQueue, reviewCoursePage, reviewQueuePage, reviewRunLabel } from "@/lib/localflow/review/urls";
import { groupFindingsByTier } from "@/lib/localflow/review/qc";
import { applyDecision, decisionFor, makeDecision, nextOpenIndex, openItems, withApproval, type DecisionOpts } from "@/lib/localflow/review/reducer";
import type { CoursePayload, Decision, DecisionAction, OverrideDoc, QueueRow, ReviewItem } from "@/lib/localflow/review/types";

const HELD_LINE = "This cannot be decided here. The course stays held until the pipeline problem is fixed and the course is rerun.";
const VISIBLE = new Set<FeatureClass>(ACTIVE_CLASSES.filter((c) => c !== "rough"));
const TIER_CLASS: Record<string, string> = {
  MAJOR: "border-red-400 bg-red-100 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  MINOR: "border-amber-400 bg-amber-100 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300",
};
const EMPTY_FC: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };
type SaveState = "idle" | "saving" | "saved" | "error";

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-muted px-1 font-mono text-[11px]">{children}</kbd>;
}

export default function ReviewApp({ courseKey, run }: { courseKey: string; run?: string }) {
  const router = useRouter();
  const api = useCallback((sub = "") => reviewApiCourse(courseKey, run, sub), [courseKey, run]);
  const [data, setData] = useState<CoursePayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [doc, setDoc] = useState<OverrideDoc | null>(null);
  const [idx, setIdx] = useState(0);
  const [showAerial, setShowAerial] = useState(true);
  const [viewIdx, setViewIdx] = useState(0);
  const [showHill, setShowHill] = useState(false);
  const [showOsm, setShowOsm] = useState(false);
  const [basemap, setBasemap] = useState<"naip" | "osm">("naip");
  const [mode, setMode] = useState<"view" | "draw">("view");
  const [osmFC, setOsmFC] = useState<GeoJSON.FeatureCollection | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [save, setSave] = useState<{ state: SaveState; error: string | null }>({ state: "idle", error: null });
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const seq = useRef(0);
  const revRef = useRef(0);
  const lastPatch = useRef<{ decision?: Decision; courseApproved?: boolean } | null>(null);

  // -- load --
  useEffect(() => {
    let cancelled = false;
    fetch(api())
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(courseLoadMessage(r.status, j.error));
        if (cancelled) return;
        const p = j as CoursePayload;
        setData(p);
        setDoc(p.overrides);
        revRef.current = p.overrides?.rev ?? 0;
        const sorted = sortItems(p.review.items);
        const first = sorted.findIndex((i) => !(p.overrides?.decisions ?? []).some((d) => d.itemId === i.id && d.action !== "reject"));
        setIdx(first >= 0 ? first : 0);
      })
      .catch((e) => !cancelled && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [api]);

  const review = data?.review ?? null;
  const sorted = useMemo(() => (review ? sortItems(review.items) : []), [review]);
  const item: ReviewItem | undefined = sorted[idx];
  const views = useMemo(() => (review ? aerialViews(review) : []), [review]);
  const view = views[Math.min(viewIdx, Math.max(0, views.length - 1))];

  // The OSM outline layer is small; fetch it once when the pack names one.
  useEffect(() => {
    if (!review?.layers.osm) return;
    let cancelled = false;
    fetch(api("/layer/osm"))
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => !cancelled && j?.type === "FeatureCollection" && setOsmFC(j as GeoJSON.FeatureCollection))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, review]);

  // -- persistence: optimistic, ONE decision (or the approval flag) per PUT, writes serialised, rev-checked.
  // A 409 (file changed elsewhere, or unreadable) reloads the page so nothing is silently overwritten.
  const persist = useCallback(
    (patch: { decision?: Decision; courseApproved?: boolean }, optimistic: OverrideDoc): Promise<boolean> => {
      lastPatch.current = patch;
      setDoc(optimistic);
      const mine = ++seq.current;
      setSave({ state: "saving", error: null });
      const job = chain.current.then(async () => {
        try {
          const r = await fetch(api("/overrides"), {
            method: "PUT", headers: { "content-type": "application/json" },
            body: JSON.stringify({ rev: revRef.current, ...patch }),
          });
          const j = await r.json();
          if (r.status === 409) {
            window.alert(`${j.error}\n\nThe page will reload.`);
            window.location.reload();
            return false;
          }
          if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
          revRef.current = (j.overrides as OverrideDoc).rev;
          if (mine === seq.current) {
            setDoc(j.overrides as OverrideDoc);
            setSave({ state: "saved", error: null });
          }
          return true;
        } catch (e) {
          if (mine === seq.current) setSave({ state: "error", error: e instanceof Error ? e.message : String(e) });
          return false;
        }
      });
      chain.current = job;
      return job;
    },
    [api],
  );

  const decide = useCallback(
    (action: DecisionAction, opts: DecisionOpts = {}) => {
      if (!item || !doc || !review) return;
      if (!isDecidable(item)) {
        setMessage(HELD_LINE);
        return;
      }
      const now = new Date().toISOString();
      const made = makeDecision(item, action, opts, now);
      if (!made.ok) {
        setMessage(made.error);
        return;
      }
      const next = applyDecision(doc, made.decision, now);
      void persist({ decision: made.decision }, next);
      const ni = nextOpenIndex(sorted, next, idx);
      if (ni !== null) {
        setIdx(ni);
        setMessage(null);
      } else {
        setMessage(openItems(review, next).length === 0 ? "Every item has a decision. Press Enter to approve the course." : "Only this item is still open.");
      }
    },
    [item, doc, review, persist, sorted, idx],
  );

  const approve = useCallback(async () => {
    if (!doc || !review) return;
    const r = withApproval(review, doc, true, new Date().toISOString());
    if (!r.ok) {
      setMessage(`Cannot approve: ${r.error}.`);
      return;
    }
    const ok = await persist({ courseApproved: true }, r.doc);
    if (!ok) return;
    try {
      const q = await fetch(reviewApiQueue(run)).then((x) => x.json());
      const nxt = (q.rows as QueueRow[]).find((x) => !x.error && x.key !== courseKey && x.needsReview && !x.approved);
      router.push(nxt ? reviewCoursePage(nxt.key, run) : reviewQueuePage(run));
    } catch {
      router.push(reviewQueuePage(run));
    }
  }, [doc, review, persist, router, courseKey, run]);

  // -- keyboard --
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || !review) return;
      if (e.key === "Escape") {
        setMode("view");
        return;
      }
      if (mode === "draw") return;
      const k = e.key.toLowerCase();
      const go = (d: number) => {
        e.preventDefault();
        setIdx((i) => Math.min(sorted.length - 1, Math.max(0, i + d)));
        setMessage(null);
      };
      if (k === "j" || e.key === "ArrowDown" || e.key === "ArrowRight") go(1);
      else if (k === "k" || e.key === "ArrowUp" || e.key === "ArrowLeft") go(-1);
      else if (/^[1-9]$/.test(e.key)) {
        const c = item?.candidates[Number(e.key) - 1];
        if (c && item && !isDecidable(item)) setMessage(HELD_LINE);
        else if (c) decide("choose", { candidateId: c.id });
        else setMessage(item?.candidates.length ? `No candidate ${e.key}.` : "This item has no candidates; use A or X.");
      } else if (k === "d") {
        if (item && !isDecidable(item)) setMessage(HELD_LINE);
        else if (item?.kind !== "green") setMessage("Redraw is only for green items; use A or X.");
        else {
          setMode("draw");
          setMessage(null);
        }
      } else if (k === "a") decide("accept");
      else if (k === "x") decide("reject");
      else if (k === "h") setShowHill((v) => !v);
      else if (k === "o") setShowOsm((v) => !v);
      else if (k === "t") setShowAerial((v) => !v);
      else if (k === "y") {
        if (views.length < 2) setMessage("No other years for this course.");
        else {
          setViewIdx((i) => cycleView(i, views.length, e.shiftKey ? -1 : 1));
          setShowAerial(true);
          setMessage(null);
        }
      }
      else if (k === "b") setBasemap((b) => (b === "naip" ? "osm" : "naip"));
      else if (e.key === "Enter") void approve();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [review, sorted, item, mode, decide, approve, views]);

  // -- map inputs --
  const course = useMemo<OSMCourse | null>(() => {
    const c = data?.course;
    if (!Array.isArray(c) || c.length === 0) return null;
    return ((c as OSMCourse[]).find((x) => x.osmId === courseKey || x.id === courseKey) ?? c[0]) as OSMCourse;
  }, [data, courseKey]);
  const hole = useMemo(() => course?.holes.find((h) => h.holeNumber === item?.hole), [course, item]);
  const geos = useMemo(() => (course ? holeFeatureGeos(course, hole) : []), [course, hole]);
  const polygonFC = useMemo(() => toPolygonFC(geos), [geos]);
  const clFC = useMemo(() => centerlineFC(hole), [hole]);
  const bFC = useMemo(() => (course ? boundaryFC(course) : EMPTY_FC), [course]);
  const decision = item && doc ? decisionFor(doc, item.id) : undefined;
  const highlightId = decision?.action === "choose" ? decision.candidateId : (item?.defaultCandidate ?? null);
  const bbox = useMemo(() => (item ? itemBbox(item, holeBbox(geos, clFC)) : null), [item, geos, clFC]);
  const outlines = useMemo(
    () => (item ? buildOutlinesFC({ item, highlightId, redraw: decision?.action === "redraw" ? decision.geometry : null, osm: showOsm ? osmFC : null }) : EMPTY_FC),
    [item, highlightId, decision, showOsm, osmFC],
  );
  const points = useMemo<MapPoint[]>(() => (item ? vendorPointList(item) : []), [item]);
  const overlays = useMemo(() => {
    const L = review?.layers;
    return {
      // Only the year in view is requested (the image source is swapped in place); the browser cache keeps visited years.
      aerial: view ? { url: api(`/layer/${view.layerName}`), corners: view.layer.corners, visible: showAerial } : null,
      hillshade: L?.hillshade ? { url: api("/layer/hillshade"), corners: L.hillshade.corners, visible: showHill, opacity: 0.6 } : null,
    };
  }, [review, api, showAerial, showHill, view]);

  if (loadError) return <div className="p-6"><div className="rounded border border-red-400 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{loadError}</div><Link className="mt-3 inline-block text-sm underline" href={reviewQueuePage(run)}>Back to the queue</Link></div>;
  if (data?.overridesError) {
    return (
      <div className="p-6">
        <div className="max-w-2xl rounded border border-red-400 bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          <b>The override file for this course cannot be used, so nothing can be saved.</b>
          <div className="mt-1">{data.overridesError}</div>
          <div className="mt-1">Nothing was overwritten. Fix or move <code>overrides/{courseKey}.json</code>, then reload.</div>
        </div>
        <Link className="mt-3 inline-block text-sm underline" href={reviewQueuePage(run)}>Back to the queue</Link>
      </div>
    );
  }
  if (!data || !review || !doc) return <div className="p-6 text-sm text-muted-foreground">Loading…</div>;

  const openCount = openItems(review, doc).length;
  const heldCount = review.items.filter((i) => !isDecidable(i)).length;
  const decided = review.items.length - openCount - heldCount;
  const stillHeld = doc.courseApproved && (review.needsReview || heldCount > 0);
  const qcForHole = data.qc?.findings.filter((f) => f.hole === item?.hole) ?? [];

  return (
    <div className="flex min-h-0 flex-1" style={{ height: "calc(100vh - 41px)" }}>
      <div className="relative min-w-0 flex-1">
        {item ? (
          <CourseMap
            mlgenFC={polygonFC}
            legacyFC={EMPTY_FC}
            centerlineFC={clFC}
            boundaryFC={bFC}
            bbox={bbox}
            visibleClasses={VISIBLE}
            rendition="mlgen"
            diff={false}
            basemap={basemap}
            selectedFid={null}
            editMode={mode}
            drawClass="green"
            onSelectFeature={() => undefined}
            onGeometryChange={() => undefined}
            onDrawComplete={(coords: Coordinate[]) => {
              setMode("view");
              const geometry: GeoJSON.Polygon = { type: "Polygon", coordinates: [closeRing(coordsToRing(coords))] };
              decide("redraw", { geometry, ...(view && !view.isCurrent && view.year !== null ? { imageYear: view.year } : {}) });
            }}
            onNaipError={() => setBasemap("osm")}
            points={points}
            overlays={overlays}
            outlinesFC={outlines}
          />
        ) : (
          <div className="p-6 text-sm text-muted-foreground">This pack has no items.</div>
        )}
        {view && (
          <div className="absolute right-3 top-3 rounded bg-black/80 px-2.5 py-1 text-sm font-semibold text-white" data-testid="aerial-badge">
            Aerial {badgeLabel(view)}{!showAerial && " (hidden)"}
          </div>
        )}
        {mode === "draw" && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 rounded bg-black/80 px-3 py-1.5 text-sm text-white">
            Drawing the green: click each corner, click the first point or double-click to finish. <Key>Esc</Key> cancels.
            {view && !view.isCurrent && view.year !== null && <div className="font-semibold" data-testid="draw-year-hint">Drawing on the {view.year} image, not the current one</div>}
          </div>
        )}
        {message && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 rounded bg-black/80 px-3 py-1.5 text-sm text-white">{message}</div>}
        {save.state === "error" && (
          <div className="absolute left-3 top-3 flex items-center gap-3 rounded border border-red-500 bg-red-600 px-3 py-1.5 text-sm text-white">
            NOT SAVED: {save.error}
            <button className="underline" onClick={() => lastPatch.current && void persist(lastPatch.current, doc)}>Retry</button>
          </div>
        )}
      </div>

      <aside className="flex w-96 shrink-0 flex-col gap-3 overflow-auto border-l border-border bg-card p-3 text-sm">
        <div>
          <div className="flex items-center gap-2">
            <Link href={reviewQueuePage(run)} className="text-xs text-muted-foreground underline">Queue</Link>
            <span className="ml-auto text-xs text-muted-foreground">
              {save.state === "saving" ? "saving…" : save.state === "saved" ? "saved" : save.state === "error" ? "NOT SAVED" : ""}
            </span>
          </div>
          <div className="mt-1 text-xs text-muted-foreground">{reviewRunLabel(run)}</div>
          <div className="mt-1 text-base font-semibold">{review.courseName} <span className="font-normal text-muted-foreground">{review.state}</span></div>
          <div className="text-xs text-muted-foreground">
            verdict {review.verdict} · {decided}/{review.items.length} decided · {openCount} open{heldCount > 0 && <> · {heldCount} held</>}
            {doc.courseApproved && (stillHeld
              ? <span className="ml-2 font-semibold text-amber-600">Approved, still held: needs a rerun</span>
              : <span className="ml-2 font-semibold text-green-600">APPROVED</span>)}
          </div>
          {data.warnings.concat(data.overridesWarnings).map((w, i) => (
            <div key={i} className="mt-1 text-xs text-amber-600">{w}</div>
          ))}
        </div>

        {doc.orphaned.length > 0 && (
          <details className="rounded border border-amber-500 p-2 text-xs">
            <summary className="cursor-pointer font-semibold text-amber-600">{doc.orphaned.length} earlier decision{doc.orphaned.length === 1 ? "" : "s"} no longer match this course</summary>
            <ul className="mt-1 flex flex-col gap-1">
              {doc.orphaned.map((o, i) => (
                <li key={i} className="text-muted-foreground">
                  <b>{String(o.itemId ?? "?")}</b> hole {String(o.hole ?? "?")}: {String(o.action ?? "?")}{o.candidateId ? ` ${String(o.candidateId)}` : ""}
                  {typeof o.note === "string" && o.note ? ` · note: "${o.note}"` : ""} · {o.reason}
                </li>
              ))}
            </ul>
            <div className="mt-1 text-muted-foreground">Kept in the override file; never applied.</div>
          </details>
        )}

        {item && (
          <div className="rounded border border-border p-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold">Hole {item.hole} · {item.kind}</span>
              <Chip className={TIER_CLASS[item.tier]}>{item.tier}</Chip>
              <span className="ml-auto text-xs text-muted-foreground">{idx + 1}/{sorted.length}</span>
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{item.codes.join(", ") || item.id}</div>
            <div className="mt-1 text-xs">
              {!isDecidable(item) ? <span className="font-semibold text-amber-600">{HELD_LINE}</span>
                : decision && isDecisionUsable(decision, item) ? <>Decision: <b>{decision.action}</b>{decision.candidateId ? ` ${decision.candidateId}` : ""}</>
                : <span className="text-red-600">Open</span>}
              {decision && !isDecidable(item) && <div className="text-muted-foreground">Stored decision kept in the file, not used: {decision.action}{decision.candidateId ? ` ${decision.candidateId}` : ""}.</div>}
              {decision && isDecidable(item) && !isDecisionUsable(decision, item) && decision.action !== "reject" && (
                <div className="text-amber-600">Stored decision ({decision.action}{decision.candidateId ? ` ${decision.candidateId}` : ", no candidate"}) can no longer be used here; decide again.</div>
              )}
              {isDecidable(item) && <div className="mt-1 text-muted-foreground">
                {item.kind === "green" ? <><Key>1</Key>-<Key>9</Key> choose · <Key>D</Key> redraw · <Key>A</Key> accept the default · <Key>X</Key> reject</> : <><Key>A</Key> accept · <Key>X</Key> reject</>}
              </div>}
            </div>
            {groupFindingsByTier(qcForHole).map((g) => {
              const lines = g.items.map((f, i) => (
                <div key={i} className="mt-0.5 text-xs text-muted-foreground">
                  <span className="font-medium">{f.code}</span>
                  {f.value !== null && <> {f.value}</>}
                  {f.threshold !== null && <> (limit {Array.isArray(f.threshold) ? f.threshold.join("–") : f.threshold})</>}
                  {f.evidence && <>: {f.evidence}</>}
                </div>
              ));
              return g.tier === "INFO" ? (
                <details key={g.tier} className="mt-1"><summary className="cursor-pointer text-xs text-muted-foreground">QC INFO ({g.items.length})</summary>{lines}</details>
              ) : (
                <div key={g.tier} className="mt-1"><div className="text-xs font-semibold">QC {g.tier} ({g.items.length})</div>{lines}</div>
              );
            })}
            <ul className="mt-2 flex flex-col gap-1">
              {item.candidates.map((c, i) => (
                <li key={c.id}>
                  <button
                    disabled={!isDecidable(item)}
                    onClick={() => decide("choose", { candidateId: c.id })}
                    className={cn("flex w-full items-center gap-2 rounded border px-2 py-1 text-left", c.id === highlightId ? "border-foreground bg-accent" : "border-border")}
                  >
                    <Key>{i + 1}</Key>
                    <span className="inline-block h-3 w-3 rounded-sm" style={{ background: candidateColor(i) }} />
                    <span className="font-medium">{c.source}</span>
                    {c.id === item.defaultCandidate && <span className="text-xs text-muted-foreground">default</span>}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {typeof c.metrics.areaM2 === "number" ? `${Math.round(c.metrics.areaM2)} m²` : ""}
                      {c.metrics.containsCentre === false ? " · misses centre" : ""}
                    </span>
                  </button>
                </li>
              ))}
              {item.candidates.length === 0 && isDecidable(item) && <li className="text-xs text-muted-foreground">No candidates: accept (A) if the flag is fine, or reject (X).</li>}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 text-xs">
          <button className={cn("rounded border px-2 py-1", showAerial && "bg-accent")} onClick={() => setShowAerial((v) => !v)} disabled={!review.layers.aerial}><Key>T</Key> aerial</button>
          <button className="rounded border px-2 py-1" onClick={() => (views.length < 2 ? setMessage("No other years for this course.") : (setViewIdx((i) => cycleView(i, views.length, 1)), setShowAerial(true)))} disabled={views.length < 2}><Key>Y</Key> {views.length < 2 ? "no other years" : "other year"}</button>
          <button className={cn("rounded border px-2 py-1", showHill && "bg-accent")} onClick={() => setShowHill((v) => !v)} disabled={!review.layers.hillshade}><Key>H</Key> hillshade</button>
          <button className={cn("rounded border px-2 py-1", showOsm && "bg-accent")} onClick={() => setShowOsm((v) => !v)} disabled={!review.layers.osm}><Key>O</Key> OSM outline</button>
          <button className="rounded border px-2 py-1" onClick={() => setBasemap((b) => (b === "naip" ? "osm" : "naip"))}><Key>B</Key> basemap {basemap}</button>
        </div>

        <ol className="flex flex-col gap-0.5 text-xs">
          {sorted.map((it, i) => {
            const d = decisionFor(doc, it.id);
            const held = !isDecidable(it);
            const open = !held && (!d || !isDecisionUsable(d, it));
            return (
              <li key={it.id}>
                <button onClick={() => { setIdx(i); setMessage(null); }} className={cn("flex w-full items-center gap-2 rounded px-1.5 py-0.5 text-left", i === idx && "bg-accent")}>
                  <span className={cn("inline-block h-2 w-2 rounded-full", held ? "bg-gray-400" : open ? (d ? "bg-orange-500" : "bg-red-500") : "bg-green-500")} />
                  <span>H{it.hole} {it.kind}</span>
                  <span className="text-muted-foreground">{it.tier}</span>
                  <span className="ml-auto text-muted-foreground">{held ? "held" : d ? d.action : ""}</span>
                </button>
              </li>
            );
          })}
        </ol>

        <div className="mt-auto border-t border-border pt-2 text-xs leading-6 text-muted-foreground">
          <div><Key>1</Key>-<Key>9</Key> choose candidate · <Key>D</Key> redraw (green items) · <Key>A</Key> accept · <Key>X</Key> reject</div>
          <div><Key>J</Key>/<Key>K</Key> or arrows: next / previous item</div>
          <div><Key>Y</Key>/<Key>Shift+Y</Key> aerial year (next / previous)</div>
          <div><Key>T</Key> aerial · <Key>H</Key> hillshade · <Key>O</Key> OSM · <Key>B</Key> basemap · <Key>Esc</Key> cancel draw</div>
          <div><Key>Enter</Key> approve the course (when nothing is open)</div>
        </div>
      </aside>
    </div>
  );
}
