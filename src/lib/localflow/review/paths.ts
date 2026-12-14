// paths.ts — pure path resolution for the review pack, always inside the review root (LOCAL_REVIEW_RUN_ROOT, or a listed run folder given by ?run=).
//
//   <root>/runs/<key>/cache/<key>.json        course data      (read only)
//   <root>/runs/<key>/qc.json                 verdict/findings (read only)
//   <root>/runs/<key>/review/review.json      the review pack  (read only)
//   <root>/runs/<key>/review/<layer file>     images / osm.geojson named in review.json `layers`
//   <root>/overrides/<key>.json               the ONLY file this tool writes (outside the run folder)

import path from "node:path";
import { isValidCourseKey } from "@/lib/localflow/config";
import { LAYER_NAMES, type LayerName, type ReviewDoc } from "./types";

export class ReviewPathError extends Error {}

export function getReviewRoot(env: Record<string, string | undefined> = process.env): { ok: true; root: string } | { ok: false; error: string } {
  const raw = env.LOCAL_REVIEW_RUN_ROOT;
  if (!raw) return { ok: false, error: "LOCAL_REVIEW_RUN_ROOT is not set (absolute path of a batch out-root)" };
  if (!path.isAbsolute(raw) || raw.includes("\0")) return { ok: false, error: "LOCAL_REVIEW_RUN_ROOT must be an absolute path" };
  return { ok: true, root: path.resolve(raw) };
}

function assertKey(key: string): void {
  if (typeof key !== "string" || !isValidCourseKey(key) || key.includes("/") || key.includes("\\") || key.includes("\0")) {
    throw new ReviewPathError(`invalid course key '${String(key).slice(0, 80)}'`);
  }
}

function inside(root: string, p: string): string {
  const resolved = path.resolve(p);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) throw new ReviewPathError("path escapes the review root");
  return resolved;
}

export const runsDir = (root: string): string => path.join(root, "runs");
export function runDir(root: string, key: string): string {
  assertKey(key);
  return inside(root, path.join(root, "runs", key));
}
export const reviewDir = (root: string, key: string): string => path.join(runDir(root, key), "review");
export const reviewJsonPath = (root: string, key: string): string => path.join(reviewDir(root, key), "review.json");
export const qcJsonPath = (root: string, key: string): string => path.join(runDir(root, key), "qc.json");
export const courseJsonPath = (root: string, key: string): string => path.join(runDir(root, key), "cache", `${key}.json`);
export function overridePath(root: string, key: string): string {
  assertKey(key);
  return inside(root, path.join(root, "overrides", `${key}.json`));
}
export function overridePrevPath(root: string, key: string): string {
  assertKey(key);
  return inside(root, path.join(root, "overrides", `${key}.prev.json`));
}

const CONTENT_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".geojson": "application/geo+json",
  ".json": "application/geo+json",
};
export function contentTypeFor(file: string): string | null {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? null;
}

/** A layer file name is a plain name: no separators, no dot-leading, no "..". */
export const SAFE_LAYER_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export function isSafeLayerFile(file: unknown): file is string {
  return typeof file === "string" && SAFE_LAYER_FILE.test(file) && !file.includes("..");
}

const ALT_NAME = /^aerial_(\d{4})$/;

/** The on-disk file for a layer — only a layer named in review.json, only a plain file in review/. */
export function layerFile(root: string, key: string, review: ReviewDoc, name: string): { path: string; contentType: string } | null {
  const alt = ALT_NAME.exec(name);
  const layer = alt
    ? review.layers.aerialAlt.find((a) => a.year === Number(alt[1]) && a.file === `aerial_${alt[1]}.jpg`)
    : (LAYER_NAMES as readonly string[]).includes(name) ? review.layers[name as LayerName] : null;
  if (!layer || !isSafeLayerFile(layer.file)) return null;
  const contentType = contentTypeFor(layer.file);
  if (!contentType) return null;
  try {
    const dir = reviewDir(root, key);
    return { path: inside(dir, path.join(dir, layer.file)), contentType };
  } catch {
    return null;
  }
}
