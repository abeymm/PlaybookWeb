// parse.ts — strict parsers/validators for review.json and the override file. Pure.

import { isSafeLayerFile } from "./paths";
import { isValidCourseKey } from "@/lib/localflow/config";
import {
  DECISION_ACTIONS,
  type Corners, type Decision, type DecisionAction, type ImageLayer, type LngLatPos, type OrphanedDecision, type OverrideDoc,
  type Result, type ReviewCandidate, type ReviewDoc, type ReviewItem, type ReviewLayers, type Tier, type Verdict,
} from "./types";

const VERDICTS: readonly Verdict[] = ["ACCEPT", "ACCEPT-minor", "HOLD", "FAILED"];
const TIERS: readonly Tier[] = ["MAJOR", "MINOR"];
export const MAX_NOTE = 2000;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 300;

function lngLat(p: unknown): LngLatPos | null {
  if (!Array.isArray(p) || p.length < 2) return null;
  const [x, y] = p as unknown[];
  if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (x < -180 || x > 180 || y < -90 || y > 90) return null;
  return [x, y];
}

function ring(r: unknown): LngLatPos[] | null {
  if (!Array.isArray(r) || r.length < 4) return null;
  const pts: LngLatPos[] = [];
  for (const p of r) {
    const ll = lngLat(p);
    if (!ll) return null;
    pts.push(ll);
  }
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (a[0] !== b[0] || a[1] !== b[1]) return null;
  const distinct = new Set(pts.slice(0, -1).map((p) => `${p[0]},${p[1]}`));
  return distinct.size >= 3 ? pts : null;
}

/** A GeoJSON Polygon with closed rings of >= 3 distinct, finite, in-range [lon,lat] points. */
export function isValidPolygon(g: unknown): g is GeoJSON.Polygon {
  if (!isObj(g) || g.type !== "Polygon" || !Array.isArray(g.coordinates) || g.coordinates.length < 1) return false;
  return g.coordinates.every((r) => ring(r) !== null);
}

const sgn = (p: LngLatPos, q: LngLatPos, r: LngLatPos): number => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
const bboxOverlap = (a: LngLatPos, b: LngLatPos, c: LngLatPos, d: LngLatPos): boolean =>
  Math.max(Math.min(a[0], b[0]), Math.min(c[0], d[0])) <= Math.min(Math.max(a[0], b[0]), Math.max(c[0], d[0])) &&
  Math.max(Math.min(a[1], b[1]), Math.min(c[1], d[1])) <= Math.min(Math.max(a[1], b[1]), Math.max(c[1], d[1]));

/** Segments ab and cd touch or cross (including collinear overlap). */
function segTouch(a: LngLatPos, b: LngLatPos, c: LngLatPos, d: LngLatPos): boolean {
  const o1 = sgn(a, b, c), o2 = sgn(a, b, d), o3 = sgn(c, d, a), o4 = sgn(c, d, b);
  if (o1 === 0 && o2 === 0) return bboxOverlap(a, b, c, d); // all four collinear
  return o1 !== o2 && o3 !== o4 ? true : (o1 === 0 && bboxOverlap(a, b, c, c)) || (o2 === 0 && bboxOverlap(a, b, d, d)) || (o3 === 0 && bboxOverlap(c, d, a, a)) || (o4 === 0 && bboxOverlap(c, d, b, b));
}

function ringArea(r: LngLatPos[]): number {
  let s = 0;
  for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return Math.abs(s) / 2;
}

/**
 * True when the exterior ring has non-zero area, no two non-adjacent edges touch or cross (a bow-tie
 * fails), and no edge folds straight back on its neighbour (a spike). Assumes a valid polygon.
 */
export function isSimplePolygon(g: GeoJSON.Polygon): boolean {
  const r = g.coordinates[0] as LngLatPos[];
  const n = r.length - 1;
  if (ringArea(r) <= 0) return false;
  for (let i = 0; i < n; i++) {
    const p = r[i], q = r[i + 1];
    const nxt = i + 2 <= n ? r[i + 2] : r[1];
    if (sgn(p, q, nxt) === 0 && (q[0] - p[0]) * (nxt[0] - q[0]) + (q[1] - p[1]) * (nxt[1] - q[1]) < 0) return false;
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segTouch(r[i], r[i + 1], r[j], r[j + 1])) return false;
    }
  }
  return true;
}

export const MAX_RING_VERTICES = 500;
export const MAX_DECISIONS = 400;
export const MAX_BODY_BYTES = 256 * 1024;

function corners(c: unknown): Corners | null {
  if (!Array.isArray(c) || c.length !== 4) return null;
  const out = c.map(lngLat);
  return out.every((p) => p !== null) ? (out as Corners) : null;
}

function imageLayer(v: unknown, name: string): ImageLayer | null | string {
  if (v === null || v === undefined) return null;
  if (!isObj(v)) return `layers.${name} must be an object or null`;
  if (!isSafeLayerFile(v.file)) return `layers.${name}.file must be a plain file name`;
  const c = corners(v.corners);
  if (!c) return `layers.${name}.corners must be 4 [lon,lat] points`;
  const year = typeof v.year === "number" && Number.isFinite(v.year) ? v.year : null;
  return { file: v.file, corners: c, year };
}

export const MAX_ALT_YEARS = 4;

/** Optional list of other aerial years. A bad entry is dropped with a warning; the pack still loads. */
function parseAerialAlt(v: unknown, current: ImageLayer | null, warnings: string[]): ImageLayer[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) {
    warnings.push("layers.aerialAlt must be a list; ignored");
    return [];
  }
  const out: ImageLayer[] = [];
  const years = new Set<number>(current?.year != null ? [current.year] : []);
  for (const [n, e] of v.entries()) {
    const at = `layers.aerialAlt[${n}]`;
    if (!isObj(e) || typeof e.year !== "number" || !Number.isInteger(e.year) || e.year < 1900 || e.year > 2100) {
      warnings.push(`${at} dropped: year must be an integer`);
      continue;
    }
    if (e.file !== `aerial_${e.year}.jpg`) {
      warnings.push(`${at} (${e.year}) dropped: file must be exactly aerial_${e.year}.jpg`);
      continue;
    }
    const c = corners(e.corners);
    if (!c) {
      warnings.push(`${at} (${e.year}) dropped: corners must be 4 [lon,lat] points`);
      continue;
    }
    if (years.has(e.year)) {
      warnings.push(`${at} (${e.year}) dropped: duplicate year`);
      continue;
    }
    if (out.length >= MAX_ALT_YEARS) {
      warnings.push(`${at} (${e.year}) dropped: at most ${MAX_ALT_YEARS} other years`);
      continue;
    }
    years.add(e.year);
    out.push({ file: e.file, corners: c, year: e.year });
  }
  return out.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

export function parseReview(raw: unknown, expectedKey?: string): Result<ReviewDoc> {
  const warnings: string[] = [];
  const fail = (error: string): Result<ReviewDoc> => ({ ok: false, error: `review.json: ${error}` });
  if (!isObj(raw)) return fail("must be a JSON object");
  if (raw.schema !== 1) return fail("schema must be 1");
  if (!isStr(raw.courseKey) || !isValidCourseKey(raw.courseKey)) return fail("courseKey is not a valid course key");
  if (expectedKey !== undefined && raw.courseKey !== expectedKey) return fail(`courseKey '${raw.courseKey}' does not match folder '${expectedKey}'`);
  if (typeof raw.courseName !== "string") return fail("courseName must be a string");
  if (typeof raw.state !== "string") return fail("state must be a string");
  if (!VERDICTS.includes(raw.verdict as Verdict)) return fail(`verdict must be one of ${VERDICTS.join(", ")}`);
  if (typeof raw.needsReview !== "boolean") return fail("needsReview must be a boolean");
  if (!isObj(raw.layers)) return fail("layers must be an object");

  const aerial = imageLayer(raw.layers.aerial, "aerial");
  if (typeof aerial === "string") return fail(aerial);
  const hillshade = imageLayer(raw.layers.hillshade, "hillshade");
  if (typeof hillshade === "string") return fail(hillshade);
  let osm: { file: string } | null = null;
  const o = raw.layers.osm;
  if (o !== null && o !== undefined) {
    if (!isObj(o) || !isSafeLayerFile(o.file)) return fail("layers.osm.file must be a plain file name");
    osm = { file: o.file };
  }
  const aerialAlt = parseAerialAlt(raw.layers.aerialAlt, aerial, warnings);
  const layers: ReviewLayers = { aerial, hillshade, osm, aerialAlt };

  if (!Array.isArray(raw.items)) return fail("items must be an array");
  const items: ReviewItem[] = [];
  const seen = new Set<string>();
  for (const [n, it] of raw.items.entries()) {
    const at = `items[${n}]`;
    if (!isObj(it)) return fail(`${at} must be an object`);
    if (!isStr(it.id)) return fail(`${at}.id must be a non-empty string`);
    if (seen.has(it.id)) return fail(`duplicate item id '${it.id}'`);
    seen.add(it.id);
    if (typeof it.hole !== "number" || !Number.isInteger(it.hole) || it.hole < 1 || it.hole > 99) return fail(`${at}.hole must be an integer 1-99`);
    if (typeof it.kind !== "string") return fail(`${at}.kind must be a string`);
    if (!TIERS.includes(it.tier as Tier)) return fail(`${at}.tier must be MAJOR or MINOR`);
    const codes = it.codes === undefined ? [] : it.codes;
    if (!Array.isArray(codes) || !codes.every((c) => typeof c === "string")) return fail(`${at}.codes must be strings`);

    const vendorPoints: Record<string, LngLatPos> = {};
    if (it.vendorPoints !== undefined && it.vendorPoints !== null) {
      if (!isObj(it.vendorPoints)) return fail(`${at}.vendorPoints must be an object`);
      for (const [k, v] of Object.entries(it.vendorPoints)) {
        const p = lngLat(v);
        if (!p) return fail(`${at}.vendorPoints.${k} must be [lon,lat]`);
        vendorPoints[k] = p;
      }
    }

    const candRaw = it.candidates === undefined ? [] : it.candidates;
    if (!Array.isArray(candRaw)) return fail(`${at}.candidates must be an array`);
    const candidates: ReviewCandidate[] = [];
    const candIds = new Set<string>();
    for (const [m, c] of candRaw.entries()) {
      if (!isObj(c) || !isStr(c.id) || typeof c.source !== "string") return fail(`${at}.candidates[${m}] needs string id and source`);
      if (candIds.has(c.id)) return fail(`${at} has duplicate candidate id '${c.id}'`);
      candIds.add(c.id);
      if (!isValidPolygon(c.geometry)) {
        warnings.push(`item '${it.id}': candidate '${c.id}' dropped (geometry is not a valid Polygon)`);
        continue;
      }
      candidates.push({ id: c.id, source: c.source, geometry: c.geometry, metrics: isObj(c.metrics) ? c.metrics : {} });
    }
    let defaultCandidate: string | null = null;
    if (typeof it.defaultCandidate === "string") {
      if (candidates.some((c) => c.id === it.defaultCandidate)) defaultCandidate = it.defaultCandidate;
      else warnings.push(`item '${it.id}': defaultCandidate '${it.defaultCandidate}' is not a usable candidate`);
    }
    items.push({
      id: it.id, hole: it.hole, kind: it.kind, codes: codes as string[], tier: it.tier as Tier, vendorPoints, defaultCandidate, candidates,
      ...(it.decidable === false ? { decidable: false } : {}),
    });
  }
  return {
    ok: true,
    warnings,
    value: {
      schema: 1, courseKey: raw.courseKey, courseName: raw.courseName, state: raw.state,
      verdict: raw.verdict as Verdict, needsReview: raw.needsReview, layers, items,
    },
  };
}

const isIso = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));

export const isDecidable = (item: ReviewItem): boolean => item.decidable !== false;

/**
 * Can the pipeline use this stored decision? No for: an item nobody can decide, a reject, a redraw on a flag item,
 * and an accept on a green item that does not name the item's current default candidate.
 * An unusable stored decision stays in the file; its item just counts as open again.
 */
export function isDecisionUsable(d: Decision, item: ReviewItem): boolean {
  if (!isDecidable(item) || d.action === "reject") return false;
  if (d.action === "redraw" && item.kind !== "green") return false;
  if (d.action === "accept" && item.kind === "green") return d.candidateId !== null && d.candidateId === item.defaultCandidate;
  return true;
}

/** The items that block approval: decidable, and without a decision the pipeline can use. */
export function blockingItems(review: ReviewDoc, decisions: Iterable<Decision>): ReviewItem[] {
  const byItem = new Map<string, Decision>();
  for (const d of decisions) byItem.set(d.itemId, d);
  return review.items.filter((i) => {
    const d = byItem.get(i.id);
    return isDecidable(i) && (!d || !isDecisionUsable(d, i));
  });
}

/**
 * Check one decision against the item it names. Returns an error message, or null when valid.
 * `isNew` false = a decision already stored: the contract rules for NEW decisions (green accept names a
 * candidate, redraw only on green, nothing on an undecidable item) are skipped, so old data is tolerated.
 */
export function validateDecisionForItem(d: unknown, item: ReviewItem, isNew = true): string | null {
  if (!isObj(d)) return "decision must be an object";
  if (d.hole !== item.hole) return `hole ${String(d.hole)} does not match item '${item.id}' (hole ${item.hole})`;
  if (!DECISION_ACTIONS.includes(d.action as DecisionAction)) return `action must be one of ${DECISION_ACTIONS.join(", ")}`;
  if (!isIso(d.at)) return "at must be an ISO date-time";
  if (typeof d.note !== "string") return "note must be a string";
  if (d.note.length > MAX_NOTE) return `note too long (max ${MAX_NOTE})`;
  if (isNew && !isDecidable(item)) return `item '${item.id}' cannot be decided here; the pipeline problem must be fixed and the course rerun`;
  const cid = d.candidateId ?? null;
  const geo = d.geometry ?? null;
  if (d.imageYear !== undefined && (d.action !== "redraw" || typeof d.imageYear !== "number" || !Number.isInteger(d.imageYear))) {
    return "imageYear must be an integer and only belongs on a redraw";
  }
  switch (d.action) {
    case "choose":
      if (typeof cid !== "string") return "candidateId is required for choose";
      if (!item.candidates.some((c) => c.id === cid)) return `candidate '${cid}' is not a candidate of item '${item.id}'`;
      if (geo !== null) return "geometry must be null for choose";
      return null;
    case "redraw":
      if (isNew && item.kind !== "green") return "redraw is only for green items";
      if (cid !== null) return "candidateId must be null for redraw";
      if (!isValidPolygon(geo)) return "redraw needs a valid Polygon geometry";
      if (geo.coordinates.length !== 1) return "redraw Polygon must have no interior rings";
      if (geo.coordinates[0].length - 1 > MAX_RING_VERTICES) return `redraw ring has too many vertices (max ${MAX_RING_VERTICES})`;
      if (!isSimplePolygon(geo)) return "redraw Polygon crosses itself or has no area";
      return null;
    case "accept":
      if (geo !== null) return "geometry must be null for accept";
      if (!isNew) return cid === null || typeof cid === "string" ? null : "candidateId must be a string or null";
      if (item.kind !== "green") return cid === null ? null : "candidateId must be null for accept on a flag item";
      if (typeof cid !== "string") return "candidateId is required for accept on a green item (the item's default candidate)";
      if (!item.candidates.some((c) => c.id === cid)) return `candidate '${cid}' is not a candidate of item '${item.id}'`;
      return null;
    default:
      if (cid !== null) return `candidateId must be null for ${String(d.action)}`;
      if (geo !== null) return `geometry must be null for ${String(d.action)}`;
      return null;
  }
}

/** `isNew` false for a decision already stored: its imageYear and the new-write contract rules are not applied. */
export function validateDecision(d: unknown, review: ReviewDoc, isNew = true): string | null {
  if (!isObj(d)) return "decision must be an object";
  const item = review.items.find((i) => i.id === d.itemId);
  if (!item) return `unknown item '${String(d.itemId).slice(0, 80)}'`;
  const err = validateDecisionForItem(d, item, isNew);
  if (err) return err;
  if (isNew && d.imageYear !== undefined && !review.layers.aerialAlt.some((a) => a.year === d.imageYear)) {
    return `imageYear ${String(d.imageYear)} is not an older aerial year of this course`;
  }
  return null;
}

function normalise(d: Record<string, unknown>): Decision {
  return {
    itemId: d.itemId as string,
    hole: d.hole as number,
    action: d.action as DecisionAction,
    candidateId: (d.candidateId as string | null | undefined) ?? null,
    geometry: (d.geometry as GeoJSON.Polygon | null | undefined) ?? null,
    ...(typeof d.imageYear === "number" ? { imageYear: d.imageYear } : {}),
    note: d.note as string,
    at: d.at as string,
  };
}

const orphan = (d: unknown, reason: string): OrphanedDecision => ({ ...(isObj(d) ? d : { value: d }), reason });

/**
 * Parse an override document against its review pack.
 * strict  = a document we are about to write: the first problem is an error.
 * lenient = a stored file: decisions that no longer fit the pack are NEVER dropped, they move to
 *           `orphaned` (with a reason) and are written back untouched on the next save.
 * A file that is not an override document at all is an error in both modes (the caller must not
 * treat it as empty).
 */
export function parseOverrides(raw: unknown, review: ReviewDoc, mode: "strict" | "lenient"): Result<OverrideDoc> {
  const warnings: string[] = [];
  const fail = (e: string): Result<OverrideDoc> => ({ ok: false, error: `overrides: ${e}` });
  if (!isObj(raw)) return fail("must be a JSON object");
  if (raw.schema !== 1) return fail("schema must be 1");
  if (raw.courseKey !== review.courseKey) return fail(`courseKey must be '${review.courseKey}'`);
  if (typeof raw.courseApproved !== "boolean") return fail("courseApproved must be a boolean");
  if (!Array.isArray(raw.decisions)) return fail("decisions must be an array");
  const rev = raw.rev === undefined ? 0 : raw.rev;
  if (typeof rev !== "number" || !Number.isInteger(rev) || rev < 0) return fail("rev must be a non-negative integer");
  const orphanedRaw = raw.orphaned === undefined ? [] : raw.orphaned;
  if (!Array.isArray(orphanedRaw) || !orphanedRaw.every((o) => isObj(o) && typeof o.reason === "string")) return fail("orphaned must be an array of objects with a reason");
  const updatedAt = raw.updatedAt ?? null;
  const approvedAt = raw.approvedAt ?? null;
  if (updatedAt !== null && !isIso(updatedAt)) return fail("updatedAt must be an ISO date-time or null");
  if (approvedAt !== null && !isIso(approvedAt)) return fail("approvedAt must be an ISO date-time or null");

  const orphaned: OrphanedDecision[] = [...(orphanedRaw as OrphanedDecision[])];
  const byItem = new Map<string, Decision>();
  for (const [n, d] of raw.decisions.entries()) {
    const err = validateDecision(d, review, false);
    if (err) {
      if (mode === "strict") return fail(`decisions[${n}]: ${err}`);
      warnings.push(`decision ${n} no longer matches this course and was set aside: ${err}`);
      orphaned.push(orphan(d, err));
      continue;
    }
    const dec = normalise(d as Record<string, unknown>);
    const earlier = byItem.get(dec.itemId);
    if (earlier) {
      if (mode === "strict") return fail(`duplicate decision for item '${dec.itemId}'`);
      warnings.push(`duplicate decision for '${dec.itemId}': the later one wins, the earlier one was set aside`);
      orphaned.push(orphan(earlier, "superseded duplicate"));
    }
    byItem.set(dec.itemId, dec);
  }
  const decisions = [...byItem.values()];
  const open = blockingItems(review, byItem.values());
  let courseApproved = raw.courseApproved;
  let approved = approvedAt as string | null;
  if (courseApproved && open.length > 0) {
    if (mode === "strict") return fail(`cannot approve while ${open.length} item(s) are open`);
    warnings.push("approval cleared: items are open again");
    courseApproved = false;
    approved = null;
  }
  if (courseApproved && approved === null && mode === "strict") return fail("approvedAt is required when courseApproved is true");
  return {
    ok: true, warnings,
    value: { schema: 1, courseKey: review.courseKey, rev, updatedAt: updatedAt as string | null, decisions, orphaned, courseApproved, approvedAt: courseApproved ? approved : null },
  };
}

/** A PUT body is a patch: the rev the page loaded plus EITHER one decision OR a courseApproved change. */
export function parsePatch(body: unknown): Result<{ rev: number; decision?: unknown; courseApproved?: boolean }> {
  const fail = (e: string): Result<{ rev: number }> => ({ ok: false, error: e });
  if (!isObj(body)) return fail("body must be an object");
  const keys = Object.keys(body).filter((k) => k !== "rev");
  if (typeof body.rev !== "number" || !Number.isInteger(body.rev) || body.rev < 0) return fail("rev must be a non-negative integer");
  if (keys.length !== 1 || (keys[0] !== "decision" && keys[0] !== "courseApproved")) return fail("body must carry exactly one of decision or courseApproved");
  if (keys[0] === "courseApproved") {
    return typeof body.courseApproved === "boolean" ? { ok: true, value: { rev: body.rev, courseApproved: body.courseApproved }, warnings: [] } : fail("courseApproved must be a boolean");
  }
  return { ok: true, value: { rev: body.rev, decision: body.decision }, warnings: [] };
}
