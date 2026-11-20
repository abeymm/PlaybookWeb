// server.ts — SERVER-ONLY fs access for the review queue (never import from a client component).
// Everything under <root>/runs is read only. The one write is <root>/overrides/<key>.json, and it is
// safe by construction: patch-only (one decision per PUT), rev-checked, history-first, atomic, and a
// file that cannot be read is never treated as empty.

import fs from "node:fs";
import path from "node:path";
import { MAX_DECISIONS, parseOverrides, parsePatch, parseReview, validateDecision } from "./parse";
import {
  courseJsonPath, layerFile, overridePath, overridePrevPath, qcJsonPath, reviewDir, reviewJsonPath, runDir, runsDir, ReviewPathError,
} from "./paths";
import { isValidCourseKey } from "@/lib/localflow/config";
import { summariseQc } from "./qc";
import { buildQueue, type QueueInput } from "./queue";
import { applyDecision, emptyOverrides, withApproval } from "./reducer";
import type { CoursePayload, Decision, OverrideDoc, QueueRow, ReviewDoc } from "./types";

export type Failure = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Failure => ({ ok: false, status, error });

/** First path that exists and is a symlink (lstat, so a link is seen, not followed). */
function symlinkIn(paths: string[]): string | null {
  for (const p of paths) {
    try {
      if (fs.lstatSync(p).isSymbolicLink()) return p;
    } catch {
      /* missing: fine */
    }
  }
  return null;
}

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
  let link: string | null;
  try {
    file = reviewJsonPath(root, key);
    link = symlinkIn([runDir(root, key), reviewDir(root, key), file]);
  } catch (e) {
    return fail(400, e instanceof ReviewPathError ? e.message : "bad key");
  }
  if (link) return fail(403, `refusing to read through a symlink: ${link}`);
  const raw = readJson(file);
  if (!raw.ok) return fail(raw.missing ? 404 : 422, raw.error);
  const parsed = parseReview(raw.value, key);
  return parsed.ok ? { ok: true, review: parsed.value, warnings: parsed.warnings } : fail(422, parsed.error);
}

type OverridesState = { state: "ok"; doc: OverrideDoc; warnings: string[] } | { state: "error"; error: string; status: number };

/** A missing file is an empty document; ANY other problem is an error state, never "empty". */
function readOverrides(root: string, key: string, review: ReviewDoc): OverridesState {
  const file = overridePath(root, key);
  const link = symlinkIn([path.dirname(file), file]);
  if (link) return { state: "error", status: 403, error: `refusing to use a symlink: ${link}` };
  const raw = readJson(file);
  if (!raw.ok) {
    if (raw.missing) return { state: "ok", doc: emptyOverrides(key), warnings: [] };
    return { state: "error", status: 409, error: `override file unreadable: ${raw.error}` };
  }
  const parsed = parseOverrides(raw.value, review, "lenient");
  if (!parsed.ok) return { state: "error", status: 409, error: `override file unusable: ${parsed.error}` };
  return { state: "ok", doc: parsed.value, warnings: parsed.warnings };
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
    const ov = readOverrides(root, key, r.review);
    if (ov.state === "error") entries.push({ key, review: null, overrides: null, error: ov.error });
    else entries.push({ key, review: r.review, overrides: ov.doc, error: null });
  }
  return buildQueue(entries);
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
  const ov = readOverrides(root, key, r.review);
  return {
    ok: true,
    payload: {
      review: r.review, warnings, qc, course: courseRaw.ok ? stripElevation(courseRaw.value) : null,
      overrides: ov.state === "ok" ? ov.doc : null,
      overridesError: ov.state === "error" ? ov.error : null,
      overridesWarnings: ov.state === "ok" ? ov.warnings : [],
    },
  };
}

/** Copy `file` into history/ under a name that never exists yet (append-only). */
function archive(file: string, historyDir: string, key: string, now: string): void {
  const stamp = now.replace(/[:.]/g, "-");
  for (let n = 0; n < 1000; n++) {
    const target = path.join(historyDir, `${key}.${stamp}${n === 0 ? "" : `-${n}`}.json`);
    try {
      fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  throw new Error("could not find a free history file name");
}

/** Write to a temp file in the same folder, fsync, rename over the target. */
function writeAtomic(file: string, text: string): void {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const fd = fs.openSync(tmp, "wx");
  try {
    fs.writeSync(fd, text);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

/**
 * The ONLY write. Body = patch {rev, decision} or {rev, courseApproved}. The server reads the current file,
 * checks `rev`, applies the reducer, keeps `orphaned` untouched, archives the current file to
 * overrides/history/, then writes atomically with rev + 1.
 */
export function saveOverrides(root: string, key: string, body: unknown, now: string): { ok: true; doc: OverrideDoc } | Failure {
  const r = loadReview(root, key);
  if (!r.ok) return r;
  const patch = parsePatch(body);
  if (!patch.ok) return fail(400, patch.error);
  const cur = readOverrides(root, key, r.review);
  if (cur.state === "error") return fail(cur.status, `${cur.error}. Nothing was written; fix or move the file, then reload.`);
  if (patch.value.rev !== cur.doc.rev) {
    return fail(409, `the override file changed since this page loaded it (page rev ${patch.value.rev}, file rev ${cur.doc.rev}); reload the page`);
  }

  let next: OverrideDoc;
  if (patch.value.decision !== undefined) {
    const err = validateDecision(patch.value.decision, r.review);
    if (err) return fail(400, err);
    next = applyDecision(cur.doc, patch.value.decision as Decision, now);
    if (next.decisions.length > MAX_DECISIONS) return fail(400, `too many decisions (max ${MAX_DECISIONS})`);
  } else {
    const a = withApproval(r.review, cur.doc, patch.value.courseApproved === true, now);
    if (!a.ok) return fail(400, a.error);
    next = a.doc;
  }
  const out: OverrideDoc = { ...next, rev: cur.doc.rev + 1 };
  const check = parseOverrides(out, r.review, "strict");
  if (!check.ok) return fail(400, check.error);

  const file = overridePath(root, key);
  const dir = path.dirname(file);
  const history = path.join(dir, "history");
  try {
    fs.mkdirSync(dir, { recursive: true });
    const link = symlinkIn([dir, file, history]);
    if (link) return fail(403, `refusing to write through a symlink: ${link}`);
    if (fs.existsSync(file)) {
      fs.mkdirSync(history, { recursive: true });
      const link2 = symlinkIn([history]);
      if (link2) return fail(403, `refusing to write through a symlink: ${link2}`);
      archive(file, history, key, now);
      fs.copyFileSync(file, overridePrevPath(root, key));
    }
    writeAtomic(file, JSON.stringify(out, null, 1));
  } catch (e) {
    return fail(500, e instanceof Error ? e.message : String(e));
  }
  return { ok: true, doc: out };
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
