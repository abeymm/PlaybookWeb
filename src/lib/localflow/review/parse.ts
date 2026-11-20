// parse.ts — strict parsers/validators for review.json and the override file. Pure.

import { isSafeLayerFile } from "./paths";
import { isValidCourseKey } from "@/lib/localflow/config";
import {
  DECISION_ACTIONS,
  type Corners, type Decision, type DecisionAction, type ImageLayer, type LngLatPos, type OverrideDoc,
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

function segCross(a: LngLatPos, b: LngLatPos, c: LngLatPos, d: LngLatPos): boolean {
  const o = (p: LngLatPos, q: LngLatPos, r: LngLatPos) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b) && o(a, b, c) * o(a, b, d) <= 0 && o(c, d, a) * o(c, d, b) <= 0;
}

/** True when no two non-adjacent edges of the exterior ring cross (a bow-tie fails). Assumes a valid polygon. */
export function isSimplePolygon(g: GeoJSON.Polygon): boolean {
  const r = g.coordinates[0] as LngLatPos[];
  const n = r.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segCross(r[i], r[i + 1], r[j], r[j + 1])) return false;
    }
  }
  return true;
}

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
  const layers: ReviewLayers = { aerial, hillshade, osm };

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
    items.push({ id: it.id, hole: it.hole, kind: it.kind, codes: codes as string[], tier: it.tier as Tier, vendorPoints, defaultCandidate, candidates });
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

/** Check one decision against the item it names. Returns an error message, or null when valid. */
export function validateDecisionForItem(d: unknown, item: ReviewItem): string | null {
  if (!isObj(d)) return "decision must be an object";
  if (d.hole !== item.hole) return `hole ${String(d.hole)} does not match item '${item.id}' (hole ${item.hole})`;
  if (!DECISION_ACTIONS.includes(d.action as DecisionAction)) return `action must be one of ${DECISION_ACTIONS.join(", ")}`;
  if (!isIso(d.at)) return "at must be an ISO date-time";
  if (typeof d.note !== "string") return "note must be a string";
  if (d.note.length > MAX_NOTE) return `note too long (max ${MAX_NOTE})`;
  const cid = d.candidateId ?? null;
  const geo = d.geometry ?? null;
  switch (d.action) {
    case "choose":
      if (typeof cid !== "string") return "candidateId is required for choose";
      if (!item.candidates.some((c) => c.id === cid)) return `candidate '${cid}' is not a candidate of item '${item.id}'`;
      if (geo !== null) return "geometry must be null for choose";
      return null;
    case "redraw":
      if (cid !== null) return "candidateId must be null for redraw";
      if (!isValidPolygon(geo)) return "redraw needs a valid Polygon geometry";
      if (!isSimplePolygon(geo)) return "redraw Polygon crosses itself";
      return null;
    default:
      if (cid !== null) return `candidateId must be null for ${String(d.action)}`;
      if (geo !== null) return `geometry must be null for ${String(d.action)}`;
      return null;
  }
}

export function validateDecision(d: unknown, review: ReviewDoc): string | null {
  if (!isObj(d)) return "decision must be an object";
  const item = review.items.find((i) => i.id === d.itemId);
  if (!item) return `unknown item '${String(d.itemId).slice(0, 80)}'`;
  return validateDecisionForItem(d, item);
}

function normalise(d: Record<string, unknown>): Decision {
  return {
    itemId: d.itemId as string,
    hole: d.hole as number,
    action: d.action as DecisionAction,
    candidateId: (d.candidateId as string | null | undefined) ?? null,
    geometry: (d.geometry as GeoJSON.Polygon | null | undefined) ?? null,
    note: d.note as string,
    at: d.at as string,
  };
}

/**
 * Parse an override document against its review pack.
 * strict  = write path: the first problem is an error (HTTP 400).
 * lenient = read path: decisions that no longer fit the pack are dropped with a warning, so a
 *           regenerated pack cannot lock the owner out of the queue.
 */
export function parseOverrides(raw: unknown, review: ReviewDoc, mode: "strict" | "lenient"): Result<OverrideDoc> {
  const warnings: string[] = [];
  const fail = (e: string): Result<OverrideDoc> => ({ ok: false, error: `overrides: ${e}` });
  if (!isObj(raw)) return fail("must be a JSON object");
  if (raw.schema !== 1) return fail("schema must be 1");
  if (raw.courseKey !== review.courseKey) return fail(`courseKey must be '${review.courseKey}'`);
  if (typeof raw.courseApproved !== "boolean") return fail("courseApproved must be a boolean");
  if (!Array.isArray(raw.decisions)) return fail("decisions must be an array");
  const updatedAt = raw.updatedAt ?? null;
  const approvedAt = raw.approvedAt ?? null;
  if (updatedAt !== null && !isIso(updatedAt)) return fail("updatedAt must be an ISO date-time or null");
  if (approvedAt !== null && !isIso(approvedAt)) return fail("approvedAt must be an ISO date-time or null");

  const byItem = new Map<string, Decision>();
  for (const [n, d] of raw.decisions.entries()) {
    const err = validateDecision(d, review);
    if (err) {
      if (mode === "strict") return fail(`decisions[${n}]: ${err}`);
      warnings.push(`decision ${n} dropped: ${err}`);
      continue;
    }
    const dec = normalise(d as Record<string, unknown>);
    if (byItem.has(dec.itemId)) {
      if (mode === "strict") return fail(`duplicate decision for item '${dec.itemId}'`);
      warnings.push(`duplicate decision for '${dec.itemId}': the later one wins`);
    }
    byItem.set(dec.itemId, dec);
  }
  const decisions = [...byItem.values()];
  const open = review.items.filter((i) => {
    const d = byItem.get(i.id);
    return !d || d.action === "reject";
  });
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
    value: { schema: 1, courseKey: review.courseKey, updatedAt: updatedAt as string | null, decisions, courseApproved, approvedAt: courseApproved ? approved : null },
  };
}
