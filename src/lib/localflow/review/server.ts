// server.ts — SERVER-ONLY fs access for the review queue (never import from a client component).
// Everything under <root>/runs is read only. The one write is <root>/overrides/<key>.json.

import fs from "node:fs";
import path from "node:path";
import { parseOverrides, parseReview } from "./parse";
import {
  courseJsonPath, layerFile, overridePath, overridePrevPath, qcJsonPath, reviewDir, reviewJsonPath, runsDir, ReviewPathError,
} from "./paths";
import { isValidCourseKey } from "@/lib/localflow/config";
import { buildQueue, type QueueInput } from "./queue";
import { emptyOverrides } from "./reducer";
import type { CoursePayload, OverrideDoc, QcSummary, QueueRow, ReviewDoc } from "./types";

export type Failure = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Failure => ({ ok: false, status, error });

function readJson(file: string): { ok: true; value: unknown } | { ok: false; missing: boolean; error: string } {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
    return { ok: false, missing, error: missing ? `missing ${file}` : String(e) };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, missing: false, error: `${path.basename(file)} is not valid JSON` };
  }
}

function loadReview(root: string, key: string): { ok: true; review: ReviewDoc; warnings: string[] } | Failure {
  let file: string;
  try {
    file = reviewJsonPath(root, key);
  } catch (e) {
    return fail(400, e instanceof ReviewPathError ? e.message : "bad key");
  }
  const raw = readJson(file);
  if (!raw.ok) return fail(raw.missing ? 404 : 422, raw.error);
  const parsed = parseReview(raw.value, key);
  return parsed.ok ? { ok: true, review: parsed.value, warnings: parsed.warnings } : fail(422, parsed.error);
}

function loadOverrides(root: string, key: string, review: ReviewDoc): { doc: OverrideDoc; warnings: string[] } {
  const raw = readJson(overridePath(root, key));
  if (!raw.ok) {
    return { doc: emptyOverrides(key), warnings: raw.missing ? [] : [`override file ignored: ${raw.error}`] };
  }
  const parsed = parseOverrides(raw.value, review, "lenient");
  return parsed.ok ? { doc: parsed.value, warnings: parsed.warnings } : { doc: emptyOverrides(key), warnings: [`override file ignored: ${parsed.error}`] };
}

export function listQueue(root: string): QueueRow[] {
  let names: string[];
  try {
    names = fs.readdirSync(runsDir(root));
  } catch {
    return [];
  }
  const entries: QueueInput[] = [];
  for (const key of names) {
    if (!isValidCourseKey(key)) continue;
    const r = loadReview(root, key);
    if (!r.ok) {
      if (r.status !== 404) entries.push({ key, review: null, overrides: null, error: r.error });
      continue; // a run folder without review.json is not a review pack
    }
    entries.push({ key, review: r.review, overrides: loadOverrides(root, key, r.review).doc, error: null });
  }
  return buildQueue(entries);
}

function summariseQc(value: unknown): QcSummary | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const list = Array.isArray(o.findings) ? o.findings : [];
  const findings = list.slice(0, 100).map((f) => {
    const x = (typeof f === "object" && f !== null ? f : { msg: String(f) }) as Record<string, unknown>;
    const code = typeof x.code === "string" ? x.code : typeof x.kind === "string" ? x.kind : null;
    const hole = typeof x.hole === "number" ? x.hole : null;
    const msg = typeof x.msg === "string" ? x.msg : typeof x.message === "string" ? x.message : "";
    return { code, hole, msg };
  });
  return { verdict: typeof o.verdict === "string" ? o.verdict : null, findingCount: list.length, findings };
}

/** The course JSON minus the per-hole elevation grids (large; the review map does not use them). */
function stripElevation(course: unknown): unknown {
  if (!Array.isArray(course)) return course;
  return course.map((c) => {
    if (typeof c !== "object" || c === null || !Array.isArray((c as { holes?: unknown }).holes)) return c;
    const holes = (c as { holes: Array<Record<string, unknown>> }).holes.map((h) => {
      const { elevation: _elevation, ...rest } = h;
      void _elevation;
      return rest;
    });
    return { ...(c as object), holes };
  });
}

export function loadCourse(root: string, key: string): { ok: true; payload: CoursePayload } | Failure {
  const r = loadReview(root, key);
  if (!r.ok) return r;
  const warnings = [...r.warnings];
  const qcRaw = readJson(qcJsonPath(root, key));
  const qc = qcRaw.ok ? summariseQc(qcRaw.value) : null;
  if (!qcRaw.ok && !qcRaw.missing) warnings.push(`qc.json unreadable: ${qcRaw.error}`);
  const courseRaw = readJson(courseJsonPath(root, key));
  if (!courseRaw.ok) warnings.push(`course data unavailable: ${courseRaw.error}`);
  const ov = loadOverrides(root, key, r.review);
  return {
    ok: true,
    payload: { review: r.review, warnings, qc, course: courseRaw.ok ? stripElevation(courseRaw.value) : null, overrides: ov.doc, overridesWarnings: ov.warnings },
  };
}

/**
 * The ONLY write: validate the whole override document strictly, keep the previous file as
 * `<key>.prev.json`, then write `<root>/overrides/<key>.json`.
 */
export function saveOverrides(root: string, key: string, body: unknown, now: string): { ok: true; doc: OverrideDoc } | Failure {
  const r = loadReview(root, key);
  if (!r.ok) return r;
  if (typeof body !== "object" || body === null || Array.isArray(body)) return fail(400, "body must be an object");
  const b = body as Record<string, unknown>;
  if (!Array.isArray(b.decisions)) return fail(400, "decisions must be an array");
  if (typeof b.courseApproved !== "boolean") return fail(400, "courseApproved must be a boolean");
  const existing = loadOverrides(root, key, r.review).doc;
  const candidate = {
    schema: 1, courseKey: key, updatedAt: now, decisions: b.decisions, courseApproved: b.courseApproved,
    approvedAt: b.courseApproved ? (existing.approvedAt ?? now) : null,
  };
  const parsed = parseOverrides(candidate, r.review, "strict");
  if (!parsed.ok) return fail(400, parsed.error);
  const file = overridePath(root, key);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file)) fs.copyFileSync(file, overridePrevPath(root, key));
    fs.writeFileSync(file, JSON.stringify(parsed.value, null, 1));
  } catch (e) {
    return fail(500, e instanceof Error ? e.message : String(e));
  }
  return { ok: true, doc: parsed.value };
}

export function readLayerFile(root: string, key: string, name: string): { ok: true; bytes: Buffer; contentType: string } | Failure {
  const r = loadReview(root, key);
  if (!r.ok) return r.status === 400 ? r : fail(404, "no such layer");
  const target = layerFile(root, key, r.review, name);
  if (!target) return fail(404, "no such layer");
  try {
    // A symlink inside review/ must not lead out of it.
    const realDir = fs.realpathSync(reviewDir(root, key));
    const real = fs.realpathSync(target.path);
    if (!real.startsWith(realDir + path.sep)) return fail(404, "no such layer");
    return { ok: true, bytes: fs.readFileSync(real), contentType: target.contentType };
  } catch {
    return fail(404, "no such layer");
  }
}
