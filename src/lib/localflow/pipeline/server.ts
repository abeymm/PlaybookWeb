// server.ts — SERVER-ONLY fs/process access for the pipeline console (never import from a client component).
// Everything here is READ ONLY (the one write path, Stop and Resume, is in controlServer.ts). Only the MAIN pass is read (state/run.json, state/ledger.jsonl, state/running/);
// reprocess passes (run-reprocess-*.json and their ledgers) are ignored in this version.
// Vendor ids (ledger `golfapiId`, timing `golfapiLongId`, work list `golfapi_id`) are held in memory only to hide them
// in log text; no function here returns one.
// The run folder and its `state` folder are lstat-checked (a linked `state` is not a run); other folders inside a run folder are trusted.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isValidCourseKey } from "@/lib/localflow/config";
import { getReviewRoot } from "@/lib/localflow/review/paths";
import { archiveOf, boardArchives, resetArchiveCache } from "./archiveServer";
import { lstatOrNull } from "./lstatOrNull";
import { attemptStartOf, buildCourseDetail, pickQc, writtenBeforeAttempt } from "./coursedetail";
import { buildCourseRows } from "./courseRows";
import { buildBoard, type Facts } from "./lanes";
import { parseLedger, type LedgerRow, type ParsedLedger } from "./ledger";
import { GONE_404 } from "./archiveText";
import { resetSummaryNames, shownName, summaryNamesFor } from "./summaryNames";
import { parseHoleFile } from "./holefile";
import { parseFinalFile } from "./finalfile";
import { parseMergedFile } from "./mergedfile";
import { courseNosamPath, finalCoursePath, holeFilePath, holesDir, isValidHoleNumber, isValidRunId, ledgerPath, logPath, markerPath, qcFilePath, courseDir, runDir, runFilePath, runningDir, timingPath } from "./paths";
import { redactIds } from "./redact";
import { parseMarker, parseRunFile, type Marker, type RunFile } from "./runfile";
import { parseTiming, stageCells, timingVendorId, type Timing } from "./stages";
import { holeProgress } from "./holes";
import { rerunStagesFor, uploadOf } from "./control";
import { blockerFor, controlFor, earlierProcessAlive, lockHeldBy, resetControlCaches, type ControlDeps } from "./controlFacts";
import type { BoardResponse, BoardRun, CourseDetailResponse, CourseSummary, FinalResponse, HoleResponse, LogResponse, MergedResponse, RunListItem } from "./types";
import { parseWorklist, type WorklistEntry } from "./worklist";
import { namesFileOf, parseListNames } from "./listNames";

export type Failure = { ok: false; status: number; error: string };
const fail = (status: number, error: string): Failure => ({ ok: false, status, error });

/** Injection points for tests; the defaults are the real host, process table, clock and environment. */
export interface ServerOpts extends ControlDeps {
  hostname?: string;
  isAlive?: (pid: number) => boolean;
  now?: () => number;
  env?: Record<string, string | undefined>;
}
export interface Ctx {
  hostname: string;
  isAlive: (pid: number) => boolean;
  now: () => number;
  env: Record<string, string | undefined>;
}

/** True unless the process does not exist (EPERM means it exists but is not ours). */
function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export const ctxOf = (o: ServerOpts = {}): Ctx => ({
  hostname: o.hostname ?? os.hostname(), isAlive: o.isAlive ?? pidAlive, now: o.now ?? Date.now, env: o.env ?? process.env,
});

const LIST_TTL_MS = 5_000;
const LOG_TAIL_BYTES = 12_000;
const listCache = new Map<string, { at: number; items: RunListItem[] }>();
const ledgerCache = new Map<string, { size: number; mtimeMs: number; parsed: ParsedLedger }>();
const worklistCache = new Map<string, { size: number; mtimeMs: number; sha: string; map: Map<string, WorklistEntry> }>();
const listNamesCache = new Map<string, { size: number; mtimeMs: number; wl: Map<string, WorklistEntry>; idsKey: string; names: Map<string, string> }>();
const LIST_NAMES_MAX_BYTES = 1_000_000;
// A found name is kept forever; a miss is remembered with the key's newest ledger row, and retried only when that row changes.
const courseFileCache = new Map<string, { size: number; mtimeMs: number; parsed: unknown }>();
const nameCache = new Map<string, { name: string } | { missStamp: string }>();

/** Forget the cached run list of a root (a new run folder was just made). */
export const forgetRunList = (root: string): void => void listCache.delete(root);

/** Forget every cache (tests). */
export function resetPipelineCaches(): void {
  listCache.clear();
  ledgerCache.clear();
  worklistCache.clear();
  listNamesCache.clear();
  nameCache.clear();
  courseFileCache.clear();
  resetControlCaches();
  resetArchiveCache();
  resetSummaryNames();
}

// ---- small fs helpers -------------------------------------------------------------------------

const isRealFile = (p: string): boolean => lstatOrNull(p)?.isFile() === true;
const isRealDir = (p: string): boolean => lstatOrNull(p)?.isDirectory() === true;

/** Read and parse a JSON file that is a plain file (not a symlink); null when missing, linked or broken. */
function readJsonFile(file: string): unknown {
  if (!isRealFile(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function childFolders(dir: string): string[] {
  try {
    return fs.readdirSync(dir).filter((n) => isValidRunId(n) && isRealDir(path.join(dir, n)));
  } catch {
    return [];
  }
}

// ---- run list ---------------------------------------------------------------------------------

export function isRunFolder(dir: string): boolean {
  if (!isRealDir(path.join(dir, "state"))) return false;
  return isRealFile(path.join(dir, "state", "run.json")) || isRealFile(path.join(dir, "state", "ledger.jsonl"));
}

export function driverAlive(run: RunFile | null, c: Ctx): boolean {
  return run !== null && run.host === c.hostname && run.pid !== null && Number.isInteger(run.pid) && run.pid > 0 && c.isAlive(run.pid);
}

function listItem(root: string, id: string, c: Ctx): RunListItem {
  const runStat = lstatOrNull(runFilePath(root, id));
  const ledgerStat = lstatOrNull(ledgerPath(root, id));
  const run = runStat?.isFile() ? parseRunFile(readJsonFile(runFilePath(root, id))) : null;
  const times = [runStat, ledgerStat].flatMap((s) => (s?.isFile() ? [s.mtimeMs] : []));
  return {
    id, hasRunFile: run !== null, hasLedger: ledgerStat?.isFile() === true, startedAt: run?.startedAt ?? null,
    changedAt: times.length ? new Date(Math.max(...times)).toISOString() : null, live: driverAlive(run, c), workers: run?.workers ?? null,
  };
}

function scan(root: string, c: Ctx): RunListItem[] {
  const ids: string[] = [];
  for (const top of childFolders(root)) {
    if (isRunFolder(path.join(root, top))) ids.push(top);
    else for (const sub of childFolders(path.join(root, top))) if (isRunFolder(path.join(root, top, sub))) ids.push(`${top}/${sub}`);
  }
  const rank = (i: RunListItem): number => Date.parse(i.changedAt ?? "") || 0;
  return ids.map((id) => listItem(root, id, c)).sort((a, b) => Number(b.live) - Number(a.live) || rank(b) - rank(a));
}

/** Run folders one or two levels under the root that hold state/run.json or state/ledger.jsonl (cached 5 s). */
export function listRuns(root: string, opts?: ServerOpts): RunListItem[] {
  const c = ctxOf(opts);
  const hit = listCache.get(root);
  if (hit && c.now() - hit.at < LIST_TTL_MS) return hit.items;
  const items = scan(root, c);
  listCache.set(root, { at: c.now(), items });
  return items;
}

// ---- per-run readers --------------------------------------------------------------------------

export function readLedger(file: string): ParsedLedger {
  const st = lstatOrNull(file);
  if (!st || !st.isFile()) return { rows: [], vendorIds: new Map() };
  const hit = ledgerCache.get(file);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.parsed;
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { rows: [], vendorIds: new Map() };
  }
  const parsed = parseLedger(text);
  ledgerCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, parsed });
  return parsed;
}

export function readMarkers(root: string, id: string): Marker[] {
  let names: string[];
  try {
    names = fs.readdirSync(runningDir(root, id));
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const key = n.endsWith(".json") ? n.slice(0, -5) : "";
    if (!isValidCourseKey(key)) return [];
    const m = parseMarker(readJsonFile(markerPath(root, id, key)));
    return m && m.key === key ? [m] : [];
  });
}

function readWorklist(file: string): { map: Map<string, WorklistEntry>; sha: string } | null {
  const st = lstatOrNull(file);
  if (!st || !st.isFile()) return null;
  const hit = worklistCache.get(file);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit;
  try {
    const bytes = fs.readFileSync(file);
    const entry = { size: st.size, mtimeMs: st.mtimeMs, sha: crypto.createHash("sha256").update(bytes).digest("hex"), map: parseWorklist(bytes.toString("utf8")) };
    worklistCache.set(file, entry);
    return entry;
  } catch {
    return null;
  }
}

/** Names from the names file next to the work list (hostile data; a regular file up to 1 MB; cached by size and write time). */
function readListNames(file: string, wl: Map<string, WorklistEntry>, idsKey: string, pre: (raw: string) => string): Map<string, string> {
  const dest = namesFileOf(file);
  const st = lstatOrNull(dest);
  if (!st || !st.isFile() || st.size > LIST_NAMES_MAX_BYTES) return new Map();
  const hit = listNamesCache.get(dest);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs && hit.wl === wl && hit.idsKey === idsKey) return hit.names;
  try {
    const names = parseListNames(fs.readFileSync(dest, "utf8"), (k) => wl.has(k), pre);
    listNamesCache.set(dest, { size: st.size, mtimeMs: st.mtimeMs, wl, idsKey, names });
    return names;
  } catch {
    return new Map();
  }
}

function readTiming(root: string, id: string, key: string): Timing | null {
  const raw = readJsonFile(timingPath(root, id, key));
  return raw === null ? null : parseTiming(raw);
}

/** Course name for a key that is not Current: no read without a ledger row; a miss is retried only when `stamp` changes. */
function nameFor(root: string, id: string, key: string, stamp: string | null): string | null {
  const ck = `${root}\0${id}\0${key}`;
  const hit = nameCache.get(ck);
  if (hit && "name" in hit) return hit.name;
  if (stamp === null || (hit && hit.missStamp === stamp)) return null;
  const name = readTiming(root, id, key)?.name ?? null;
  nameCache.set(ck, name === null ? { missStamp: stamp } : { name });
  return name;
}

function listHoles(root: string, id: string, key: string): { name: string; mtimeMs: number }[] {
  const dir = holesDir(root, id, key);
  if (!isRealDir(dir)) return [];
  try {
    return fs.readdirSync(dir).flatMap((name) => {
      const st = lstatOrNull(path.join(dir, name));
      return st?.isFile() ? [{ name, mtimeMs: st.mtimeMs }] : [];
    });
  } catch {
    return [];
  }
}

// ---- board ------------------------------------------------------------------------------------

function rowStamps(rows: LedgerRow[]): Map<string, string> {
  return new Map(rows.map((r) => [r.key, `${r.attempt}|${r.started}|${r.ended}|${r.status}`]));
}

/** `fallback` (names file and saved summaries) names only a course the run gives no name. */
function makeFacts(root: string, id: string, run: RunFile | null, markers: Marker[], wl: Map<string, WorklistEntry>, rows: LedgerRow[], fallback: Map<string, string>): (key: string) => Facts {
  const byKey = new Map(markers.map((m) => [m.key, m]));
  const stamps = rowStamps(rows);
  return (key) => {
    const state = wl.get(key)?.state ?? null;
    const m = byKey.get(key);
    if (!m) return { name: nameFor(root, id, key, stamps.get(key) ?? null) ?? fallback.get(key) ?? null, state, stages: [], holes: { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null } };
    const timing = readTiming(root, id, key);
    if (timing?.name) nameCache.set(`${root}\0${id}\0${key}`, { name: timing.name });
    const stages = run === null ? [] : stageCells({
      stageOrder: run.stageOrder, optionalStages: run.optionalStages, stagesArg: run.stagesArg, defaultStages: run.defaultStages,
      courseRunFlags: run.courseRunFlags, timing, attemptStartedAt: m.started, rerunFrom: run.rerun?.keys.includes(key) ? run.rerun.from : null, uploadOnly: m.uploadOnly === true,
    });
    return { name: timing?.name ?? fallback.get(key) ?? null, state, stages, holes: holeProgress(listHoles(root, id, key), Date.parse(m.started), timing?.holes ?? null) };
  };
}

function boardRun(root: string, id: string, run: RunFile | null, live: boolean, wlChanged: boolean, c: Ctx): BoardRun {
  const review = getReviewRoot(c.env);
  return {
    id, hasRunFile: run !== null, startedAt: run?.startedAt ?? null, live, workers: run?.workers ?? null,
    gitCommit: run?.gitCommit ? run.gitCommit.slice(0, 7) : null, pass: run?.pass ?? null, stagesArg: run?.stagesArg ?? null,
    worklistChanged: wlChanged, reviewLinkable: review.ok && review.root === runDir(root, id),
  };
}

/** The work list named by run.json, read only when it lies inside the runs root; otherwise it counts as unreadable. */
function loadWorklist(root: string, run: RunFile | null): { map: Map<string, WorklistEntry>; changed: boolean; file: string | null } {
  if (!run?.worklist) return { map: new Map(), changed: false, file: null };
  const file = path.resolve(run.worklist.path);
  const w = file.startsWith(root + path.sep) ? readWorklist(file) : null;
  if (!w) return { map: new Map(), changed: true, file: null };
  return { map: w.map, changed: run.worklist.sha256 !== null && w.sha !== run.worklist.sha256, file };
}

const knownIds = (ledger: ParsedLedger, wl: Map<string, WorklistEntry>): string[] => [
  ...ledger.vendorIds.values(), ...[...wl.values()].flatMap((e) => (e.vendorId ? [e.vendorId] : [])),
];

export function readRun(root: string, id: string): RunFile | null {
  return parseRunFile(readJsonFile(runFilePath(root, id)));
}

/** Course keys the board knows for a run: a ledger row or a work list row. Keys only; no vendor id. */
export function boardKeysFor(root: string, id: string): Set<string> {
  return new Set([...readLedger(ledgerPath(root, id)).rows.map((r) => r.key), ...loadWorklist(root, readRun(root, id)).map.keys()]);
}

/** Every vendor id known for a run (ledger and work list), to hide in text. In memory only. */
export function vendorIdsFor(root: string, id: string): string[] {
  return knownIds(readLedger(ledgerPath(root, id)), loadWorklist(root, readRun(root, id)).map);
}

/** The board of one listed run (main pass only). 404 for an id `listRuns` did not return. */
export function loadBoard(root: string, id: string, opts?: ServerOpts): { ok: true; board: BoardResponse } | Failure {
  const c = ctxOf(opts);
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const run = readRun(root, id);
  const ledger = readLedger(ledgerPath(root, id));
  const markers = readMarkers(root, id);
  const wl = loadWorklist(root, run);
  const ids = knownIds(ledger, wl.map);
  const hide = (t: string | null): string | null => (t === null ? null : redactIds(t, ids));
  const live = driverAlive(run, c);
  const listNames = new Map([...(wl.file ? readListNames(wl.file, wl.map, ids.join("\0"), (t) => hide(t) ?? t) : new Map<string, string>())].map(([k, n]) => [k, hide(n) ?? n]));
  const { byKey: archives, totals: archiveTotals } = boardArchives(root, id, ledger.rows);
  // A saved summary names a course whose timing file is gone; it wins over the names file (which is only a fallback).
  const ledgerStat = lstatOrNull(ledgerPath(root, id));
  const stamp = ledgerStat === null ? null : `${ledgerStat.size}|${ledgerStat.mtimeMs}|${ids.join("\0")}`;
  const saved = summaryNamesFor(`${root}\0${id}`, stamp, ledger.rows, hide, (key) => ownIdKnown(key, ledger, wl.map));
  const names = new Map([...listNames, ...saved]);
  const facts = makeFacts(root, id, run, markers, wl.map, ledger.rows, names);
  const readyHeld = new Set([...archives].flatMap(([key, a]) => (a.held?.ready ? [key] : [])));
  const b = buildBoard({ run, rows: ledger.rows, markers, driverAlive: live, now: c.now(), facts, readyHeld });
  const courses = buildCourseRows(b, wl.map, (key) => facts(key).name).map((x) => {
    const a = archives.get(x.key);
    const archive = a && { upload: a.upload, local: a.local, keptForReview: a.keptForReview, removalIncomplete: a.removalIncomplete, holes: a.summary?.holes ?? null, ...(a.held && { held: a.held }) };
    return { ...x, detail: hide(x.detail), worklistClass: hide(x.worklistClass), ...(archive && { archive }) };
  });
  return {
    ok: true,
    board: {
      run: boardRun(root, id, run, live, wl.changed, c),
      control: controlFor(root, id, run, live, b, opts ?? {}, c.env, c.now(), !live && earlierProcessAlive(markers, opts ?? {}), !live && lockHeldBy(root, id, c)),
      counts: b.counts, eta: b.eta, pending: b.pending?.map((x) => ({ ...x, lastPriorFailureClass: hide(x.lastPriorFailureClass) })) ?? null, current: b.current,
      completed: b.completed.map((x) => ({ ...x, failureClass: hide(x.failureClass) })), courses, archiveTotals, generatedAt: new Date(c.now()).toISOString(),
    },
  };
}

// ---- log tail ---------------------------------------------------------------------------------

function attemptFor(key: string, markers: Marker[], ledger: ParsedLedger): number {
  const m = markers.find((x) => x.key === key);
  if (m && m.attempt >= 1) return m.attempt;
  const newest = [...ledger.rows].reverse().find((r) => r.key === key && r.attempt >= 1);
  return newest?.attempt ?? 0;
}

/**
 * The last `maxBytes` of a file from ONE open/fstat/read, so "whole file or cut" is decided from the same size that
 * the bytes came from. A cut tail drops its first partial line so a half-cut id can never show. null when unreadable.
 */
function readTail(file: string, maxBytes: number): string | null {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    const n = fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.subarray(0, n).toString("utf8");
    if (start === 0) return text;
    const nl = text.indexOf("\n");
    return nl < 0 ? "" : text.slice(nl + 1);
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

const NO_LOG = (key: string, attempt: number): LogResponse => ({ key, attempt, tail: null, note: "no log yet" });

/** The last 12 KB of the attempt log with every known vendor id hidden; withheld when this course's id is unknown. */
export function loadLogTail(root: string, id: string, key: string, opts?: ServerOpts): { ok: true; log: LogResponse } | Failure {
  if (!isValidCourseKey(key)) return fail(400, "invalid course key");
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const ledger = readLedger(ledgerPath(root, id));
  const attempt = attemptFor(key, readMarkers(root, id), ledger);
  const file = attempt >= 1 ? logPath(root, id, key, attempt) : null;
  if (file === null || !isRealFile(file)) return { ok: true, log: NO_LOG(key, attempt) };
  const wl = loadWorklist(root, readRun(root, id)).map;
  const own = ledger.vendorIds.get(key) ?? wl.get(key)?.vendorId ?? null;
  if (own === null || own.length < 4) {
    return { ok: true, log: { key, attempt, tail: null, note: "log withheld: the id to hide in it is not known for this course" } };
  }
  const longId = timingVendorId(readJsonFile(timingPath(root, id, key)));
  const text = readTail(file, LOG_TAIL_BYTES);
  if (text === null) return { ok: true, log: NO_LOG(key, attempt) };
  return { ok: true, log: { key, attempt, tail: redactIds(text, [...knownIds(ledger, wl), ...(longId ? [longId] : [])]), note: null } };
}

// ---- one hole's shapes ------------------------------------------------------------------------

const NOT_READY = (): Failure => fail(404, "hole not ready");
const REMOVED = (): Failure => fail(404, GONE_404);

/** True when the course was uploaded and its local folder is gone (read on the failure path only). */
function removedAfterUpload(root: string, id: string, key: string): boolean {
  return archiveOf(root, id, key, readLedger(ledgerPath(root, id)).rows.filter((r) => r.key === key)).local === "removed";
}

/** Read one hole file: one lstat (plain file only), one read; the write time is that file's own mtime. */
function readHoleFile(file: string): { value: unknown; mtimeMs: number } | null {
  const st = lstatOrNull(file);
  if (!st || !st.isFile()) return null;
  try {
    return { value: JSON.parse(fs.readFileSync(file, "utf8")), mtimeMs: st.mtimeMs };
  } catch {
    return null;
  }
}

/** The shapes of one hole of a listed run. 404 "hole not ready" for a missing, linked, unreadable or unparsable file. */
export function loadHole(root: string, id: string, key: string, n: number, opts?: ServerOpts): { ok: true; hole: HoleResponse } | Failure {
  if (!isValidCourseKey(key)) return fail(400, "invalid course key");
  if (!isValidHoleNumber(n)) return fail(400, "invalid hole number");
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const file = readHoleFile(holeFilePath(root, id, key, n));
  const hole = file === null ? null : parseHoleFile(file.value, { key, hole: n, writtenAt: new Date(file.mtimeMs).toISOString() });
  if (hole !== null) return { ok: true, hole };
  return removedAfterUpload(root, id, key) ? REMOVED() : NOT_READY();
}

// ---- the merge across holes -------------------------------------------------------------------

const COURSE_FILE_CACHE_MAX = 8;
const MERGED_NOT_READY = (): Failure => fail(404, "merged shapes not ready");
const FINAL_NOT_READY = (): Failure => fail(404, "final course not ready");

/**
 * A big course file (merged: 9 to 12 MB of JSON; final: similar), parsed and picked by `parse`; the raw JSON is never kept.
 * One lstat when cached; re-read when the file's mtime or size changed. At most 8 files are kept (merged and final share
 * the limit: one course page uses 2); the oldest goes first. null for a missing, linked, unreadable or unparsable file; an unusable file is remembered
 * (as null) against the same mtime and size, a missing one is not.
 */
function readCourseFile<T>(file: string, parse: (value: unknown, writtenAt: string) => T | null): T | null {
  const st = lstatOrNull(file);
  if (!st || !st.isFile()) return null;
  const hit = courseFileCache.get(file);
  if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs) return hit.parsed as T | null;
  let parsed: T | null = null;
  try {
    parsed = parse(JSON.parse(fs.readFileSync(file, "utf8")), new Date(st.mtimeMs).toISOString());
  } catch {
    parsed = null;
  }
  courseFileCache.delete(file);
  courseFileCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, parsed });
  while (courseFileCache.size > COURSE_FILE_CACHE_MAX) courseFileCache.delete(courseFileCache.keys().next().value as string);
  return parsed;
}

/** The merged file, picked. `stale` in the result is always false here: it depends on the attempt, not the file. */
const readMerged = (file: string, key: string): MergedResponse | null =>
  readCourseFile(file, (value, writtenAt) => parseMergedFile(value, { key, writtenAt, stale: false }));

const readFinal = (file: string, key: string): FinalResponse | null =>
  readCourseFile(file, (value, writtenAt) => parseFinalFile(value, { key, writtenAt, stale: false }));

/** The merged file of a course with its stale flag against the newest attempt's start. */
function mergedFor(root: string, id: string, key: string, marker: Marker | null, rows: LedgerRow[]): MergedResponse | null {
  const merged = readMerged(courseNosamPath(root, id, key), key);
  if (merged === null) return null;
  return { ...merged, stale: writtenBeforeAttempt(Date.parse(merged.writtenAt), attemptStartOf(marker, rows)) };
}

/** The merged shapes of a listed run's course. 404 "merged shapes not ready" for a missing, linked, unreadable or unparsable file. */
export function loadMerged(root: string, id: string, key: string, opts?: ServerOpts): { ok: true; merged: MergedResponse } | Failure {
  if (!isValidCourseKey(key)) return fail(400, "invalid course key");
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const merged = mergedFor(root, id, key, readMarkers(root, id).find((m) => m.key === key) ?? null, readLedger(ledgerPath(root, id)).rows.filter((r) => r.key === key));
  if (merged !== null) return { ok: true, merged };
  return removedAfterUpload(root, id, key) ? REMOVED() : MERGED_NOT_READY();
}

/** The final file of a course with its stale flag against the newest attempt's start (the merged rule). */
function finalFor(root: string, id: string, key: string, marker: Marker | null, rows: LedgerRow[]): FinalResponse | null {
  const final = readFinal(finalCoursePath(root, id, key), key);
  if (final === null) return null;
  return { ...final, stale: writtenBeforeAttempt(Date.parse(final.writtenAt), attemptStartOf(marker, rows)) };
}

/** The final course of a listed run's course. 404 "final course not ready" for a missing, linked, unreadable or unparsable file. */
export function loadFinal(root: string, id: string, key: string, opts?: ServerOpts): { ok: true; final: FinalResponse } | Failure {
  if (!isValidCourseKey(key)) return fail(400, "invalid course key");
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const final = finalFor(root, id, key, readMarkers(root, id).find((m) => m.key === key) ?? null, readLedger(ledgerPath(root, id)).rows.filter((r) => r.key === key));
  if (final !== null) return { ok: true, final };
  return removedAfterUpload(root, id, key) ? REMOVED() : FINAL_NOT_READY();
}

// ---- one course's drill-down ------------------------------------------------------------------

/** True when the run has any record of the key: a marker, a ledger row, the start's list, a skip, or a `runs/<key>` folder. */
function hasRecord(root: string, id: string, key: string, run: RunFile | null, markers: Marker[], rows: LedgerRow[]): boolean {
  return markers.some((m) => m.key === key) || rows.some((r) => r.key === key) || run?.toRun.includes(key) === true
    || run?.skipped.some((s) => s.key === key) === true || isRealDir(courseDir(root, id, key));
}

/** The course's own id is unknown (or too short to hide): its log, quality-check evidence and non-token failure text are withheld. */
function ownIdKnown(key: string, ledger: ParsedLedger, wl: Map<string, WorklistEntry>): boolean {
  const own = ledger.vendorIds.get(key) ?? wl.get(key)?.vendorId ?? null;
  return own !== null && own.length >= 4;
}

/** The saved summary with vendor ids hidden in its free text (name, verdict, sources). */
function hideSummary(s: CourseSummary, hide: (t: string) => string | null): CourseSummary {
  const h = (t: string | null): string | null => (t === null ? null : hide(t));
  return { ...s, name: shownName(s.name, h), verdict: h(s.verdict), guardSetVersion: h(s.guardSetVersion), sources: { ...s.sources, treeSource: h(s.sources.treeSource), demSource: h(s.sources.demSource) } };
}

/** "Run again…" is offered only where a start from the page is: the same facts as the board's `startBlocked` (not live, no earlier process, lock free, start blocker null). */
function rerunOffered(root: string, id: string, run: RunFile, markers: Marker[], opts: ServerOpts | undefined, c: Ctx): boolean {
  return !earlierProcessAlive(markers, opts ?? {}) && !lockHeldBy(root, id, c) && blockerFor(root, id, run, opts ?? {}, c.env, c.now(), false, "start") === null;
}

/** The drill-down of one course of a listed run. 404 for an unlisted run, and 404 "course not found" without any record of the key. */
export function loadCourseDetail(root: string, id: string, key: string, opts?: ServerOpts): { ok: true; course: CourseDetailResponse } | Failure {
  const c = ctxOf(opts);
  if (!isValidCourseKey(key)) return fail(400, "invalid course key");
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return fail(404, "no such run");
  const run = readRun(root, id);
  const ledger = readLedger(ledgerPath(root, id));
  const markers = readMarkers(root, id);
  if (!hasRecord(root, id, key, run, markers, ledger.rows)) return fail(404, "course not found");
  const wl = loadWorklist(root, run).map;
  const timingRaw = readJsonFile(timingPath(root, id, key));
  const timing = timingRaw === null ? null : parseTiming(timingRaw);
  const longId = timingVendorId(timingRaw);
  const ids = [...knownIds(ledger, wl), ...(longId ? [longId] : [])];
  const hide = (t: string): string => redactIds(t, ids);
  const hideOwn = ownIdKnown(key, ledger, wl) ? hide : (): string | null => null;
  const qc = pickQc(readJsonFile(qcFilePath(root, id, key)), hideOwn);
  const own = ledger.rows.filter((r) => r.key === key);
  const archive = archiveOf(root, id, key, own);
  const summary = archive.summary && hideSummary(archive.summary, hideOwn); // the stricter one: withheld when the own id is unknown, like the board
  const live = driverAlive(run, c);
  const attempt = attemptFor(key, markers, ledger);
  const logFile = attempt >= 1 ? logPath(root, id, key, attempt) : null;
  const merged = mergedFor(root, id, key, markers.find((m) => m.key === key) ?? null, ledger.rows.filter((r) => r.key === key));
  const final = finalFor(root, id, key, markers.find((m) => m.key === key) ?? null, ledger.rows.filter((r) => r.key === key));
  const course = buildCourseDetail({
    runId: id, live, run, key, name: timing?.name ?? summary?.name ?? null, state: wl.get(key)?.state ?? null, marker: markers.find((m) => m.key === key) ?? null,
    driverAlive: live, rows: ledger.rows, timing, holeFiles: listHoles(root, id, key), qc, hasLog: logFile !== null && isRealFile(logFile),
    merge: merged === null ? null : { writtenAt: merged.writtenAt, stale: merged.stale, counts: merged.counts },
    final: final === null ? null : { writtenAt: final.writtenAt, stale: final.stale, counts: final.counts, unowned: final.unowned, cleanup: final.cleanup }, now: c.now(), redact: hideOwn,
    resumable: run !== null && blockerFor(root, id, run, opts ?? {}, c.env, c.now()) === null,
    archive, summary, folderExists: archive.folderExists, reviewLinkable: ((r) => r.ok && r.root === runDir(root, id))(getReviewRoot(c.env)), uploadOn: run?.launch ? uploadOf(run.launch).on : false,
    rerunStages: run !== null && !live && rerunOffered(root, id, run, markers, opts, c) ? rerunStagesFor(run) : null,
  });
  return { ok: true, course };
}
