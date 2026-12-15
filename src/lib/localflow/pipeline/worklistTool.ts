// worklistTool.ts — pure: the command and the answers of the Python work list tool (search and add). No fs, no process.
// The tool's output is hostile data: parsed strictly, names cleaned. The answers carry no vendor id.

import path from "node:path";
import { isValidCourseKey } from "@/lib/localflow/config";
import { filterProblem } from "./addText";
import type { CheckedPaths, ResumeSpec } from "./control";
import { cleanName, count, isObj, joined } from "./plan";
import type { AddedCourse, AddResponse, BulkResponse, NotAddedCourse, SearchCourse, SearchResponse } from "./types";

export const TOOL_FILE = "worklist_tool.py";
export const MAX_SEARCH = 50;
export const MAX_KEYS = 10;
export const MAX_BULK = 500;
export const MAX_BULK_SAMPLE = 50;
const MAX_FLAGS = 20;

export const NO_TOOL = "The pipeline code on this Mac does not have the work list tool yet.";
export const ID_SECRET_SENTENCE = "The id secret is not available to the console.";
export const CHANGED_SENTENCE = "The work list changed while adding. Try again.";
export const OWN_COLUMNS = "This run uses its own column names. Add courses from the terminal.";
export const NOT_CSV = "The work list of this run is not a .csv file.";
export const GENERIC_REFUSAL = "The work list tool refused the request.";
const REFUSED_PREFIX = "worklist_tool refused: ";

/** The tool sits beside the checked driver script. */
export const toolPathOf = (checked: CheckedPaths): string => path.join(path.dirname(checked.script), TOOL_FILE);

export interface ToolPaths {
  /** Real path of the recorded work list. */
  worklist: string;
  /** Real path of the recorded course database folder. */
  dbDir: string;
  /** The tool file exists and is a regular file (a fact the server read). */
  toolIsFile: boolean;
  /** The recorded start names its own work list columns. */
  ownColumns?: boolean;
}

export interface SearchInput {
  query?: string;
  state?: string;
}

/** A sentence when the name and state are not allowed: an empty name needs a state; a non-empty name follows the name rule; a state is two capitals. */
export const validateFilter = (query: string | undefined, state: string | undefined): string | null => filterProblem(query, state);

/** A sentence when the search input is not allowed, else null. */
export const validateSearch = (i: SearchInput): string | null => validateFilter(i.query, i.state);

const hasQuery = (query: string | undefined): query is string => (query ?? "").trim() !== "";

/** A sentence when the keys are not allowed (1 to 10, each a valid course key, no duplicates), else null. */
export function validateKeys(keys: string[]): string | null {
  if (keys.length < 1 || keys.length > MAX_KEYS) return "Choose 1 to 10 courses.";
  if (keys.some((k) => typeof k !== "string" || !isValidCourseKey(k))) return "A chosen course key is not valid.";
  return new Set(keys).size === keys.length ? null : "A course was chosen twice.";
}

function base(sub: "search" | "add", checked: CheckedPaths, p: ToolPaths): string[] {
  return ["-B", "-u", toolPathOf(checked), sub, "--db-dir", p.dbDir, "--worklist", p.worklist];
}

const spec = (checked: CheckedPaths, args: string[]): ResumeSpec => ({ command: checked.python, args, cwd: checked.cwd });

/** The search command: the query is ONE argument. A sentence when the tool is missing or the input is refused. */
export function buildSearchSpec(checked: CheckedPaths, p: ToolPaths, i: SearchInput): ResumeSpec | string {
  if (!p.toolIsFile) return NO_TOOL;
  const bad = validateSearch(i);
  if (bad !== null) return bad;
  const state = i.state === undefined ? [] : ["--state", i.state];
  const query = hasQuery(i.query) ? ["--query", i.query.trim()] : [];
  return spec(checked, [...base("search", checked, p), ...query, ...state, "--limit", String(MAX_SEARCH)]);
}

export interface BulkInput extends SearchInput {
  /** The preview's confirm value; needed for the real add only. */
  confirm?: string;
}

export const OPEN_PREVIEW = "Open the preview again.";

/** The bulk command: a filter, never keys. Plan = `--dry-run` (writes nothing); add = `--expect <confirm>` (the preview's value). */
export function buildBulkSpec(checked: CheckedPaths, p: ToolPaths, i: BulkInput, mode: "plan" | "add"): ResumeSpec | string {
  if (!p.toolIsFile) return NO_TOOL;
  if (p.ownColumns === true) return OWN_COLUMNS;
  if (!p.worklist.toLowerCase().endsWith(".csv")) return NOT_CSV;
  const bad = validateFilter(i.query, i.state);
  if (bad !== null) return bad;
  if (mode === "add" && !(typeof i.confirm === "string" && SHA.test(i.confirm))) return OPEN_PREVIEW;
  const query = hasQuery(i.query) ? ["--query", i.query.trim()] : [];
  const state = i.state === undefined ? [] : ["--state", i.state];
  const tail = mode === "plan" ? ["--dry-run"] : ["--expect", i.confirm as string];
  return spec(checked, [...base("add", checked, p), "--only-runnable", ...query, ...state, "--max", String(MAX_BULK), ...tail]);
}

/** The add command: runnable courses only, one `--key` per key. */
export function buildAddSpec(checked: CheckedPaths, p: ToolPaths, keys: string[]): ResumeSpec | string {
  if (!p.toolIsFile) return NO_TOOL;
  if (p.ownColumns === true) return OWN_COLUMNS;
  if (!p.worklist.toLowerCase().endsWith(".csv")) return NOT_CSV;
  const bad = validateKeys(keys);
  if (bad !== null) return bad;
  return spec(checked, [...base("add", checked, p), "--only-runnable", ...keys.flatMap((k) => ["--key", k])]);
}

// ---- answers --------------------------------------------------------------------------------------

const CLASSES = ["RUN", "RUN-degraded", "SKIP-needs-seed"] as const;
const FLAG = /^[A-Z0-9_]{1,40}$/;
const SHA = /^[0-9a-f]{64}$/;

export function oneObject(stdout: string): Record<string, unknown> | null {
  const lines = stdout.split("\n").filter((l) => l.trim() !== "");
  if (lines.length !== 1) return null;
  try {
    const v: unknown = JSON.parse(lines[0]);
    return isObj(v) ? v : null;
  } catch {
    return null;
  }
}

const goodKey = (v: unknown): v is string => typeof v === "string" && isValidCourseKey(v);

export interface SearchLine {
  total: number;
  courses: { key: string; club: string | null; course: string | null; city: string | null; state: string | null; holes: number | null; inList: boolean }[];
}

function parseFound(v: unknown): SearchLine["courses"][number] | null {
  if (!isObj(v) || !goodKey(v.key) || typeof v.inList !== "boolean") return null;
  if (v.holes !== null && !(count(v.holes) && v.holes <= 200)) return null;
  const [club, course, city, state] = [v.club, v.course, v.city, v.state].map(cleanName);
  if ([club, course, city, state].includes(undefined)) return null;
  return { key: v.key, club: club as string | null, course: course as string | null, city: city as string | null, state: state as string | null, holes: v.holes as number | null, inList: v.inList };
}

/** The search answer from the tool's stdout; null for anything but exactly one valid line. */
export function parseSearchLine(stdout: string): SearchLine | null {
  const v = oneObject(stdout);
  if (v === null || v.search !== 1 || !count(v.total) || !Array.isArray(v.courses) || v.courses.length > MAX_SEARCH) return null;
  const courses = v.courses.map(parseFound);
  return courses.some((c) => c === null) ? null : { total: v.total, courses: courses as SearchLine["courses"] };
}

export function toSearchResponse(run: string, l: SearchLine): SearchResponse {
  const courses = l.courses.map((c): SearchCourse => ({ key: c.key, name: joined(c.club, c.course, " · "), place: joined(c.city, c.state, ", "), holes: c.holes, inList: c.inList }));
  return { run, total: l.total, courses };
}

type Cls = (typeof CLASSES)[number];
const flagsOf = (v: unknown): string[] | null =>
  Array.isArray(v) && v.length <= MAX_FLAGS && v.every((f) => typeof f === "string" && FLAG.test(f)) ? (v as string[]) : null;
const classOf = (v: unknown): Cls | null => (CLASSES as readonly unknown[]).includes(v) ? (v as Cls) : null;

export interface AddLine {
  rows: number;
  sha: string;
  added: { key: string; club: string | null; course: string | null; city: string | null; state: string | null; cls: "RUN" | "RUN-degraded"; flags: string[] }[];
  already: string[];
  notAdded: { key: string; cls: Cls; flags: string[] }[];
}

function parseAdded(v: unknown): AddLine["added"][number] | null {
  if (!isObj(v) || !goodKey(v.key)) return null;
  const cls = classOf(v.class);
  const flags = flagsOf(v.flags);
  const [club, course, city, state] = [v.club, v.course, v.city, v.state].map(cleanName);
  if (cls === null || cls === "SKIP-needs-seed" || flags === null || [club, course, city, state].includes(undefined)) return null;
  return { key: v.key, club: club as string | null, course: course as string | null, city: city as string | null, state: state as string | null, cls, flags };
}

function parseNotAdded(v: unknown): AddLine["notAdded"][number] | null {
  if (!isObj(v) || !goodKey(v.key)) return null;
  const cls = classOf(v.class);
  const flags = flagsOf(v.flags);
  return cls === null || flags === null ? null : { key: v.key, cls, flags };
}

const listOf = <T>(v: unknown, one: (x: unknown) => T | null): T[] | null => {
  if (!Array.isArray(v) || v.length > MAX_KEYS) return null;
  const out = v.map(one);
  return out.some((x) => x === null) ? null : (out as T[]);
};

/** The add answer from the tool's stdout; null for anything but exactly one valid line. */
export function parseAddLine(stdout: string): AddLine | null {
  const v = oneObject(stdout);
  if (v === null || v.add !== 1 || !count(v.rows) || typeof v.worklistSha256 !== "string" || !SHA.test(v.worklistSha256)) return null;
  const added = listOf(v.added, parseAdded);
  const already = listOf(v.already, (k) => (goodKey(k) ? k : null));
  const notAdded = v.notAdded === undefined ? [] : listOf(v.notAdded, parseNotAdded);
  return added === null || already === null || notAdded === null ? null : { rows: v.rows, sha: v.worklistSha256, added, already, notAdded };
}

/** The page's answer: no hash, no keys of the courses that were already in the list. */
export function toAddResponse(run: string, l: AddLine): AddResponse {
  const added = l.added.map((c): AddedCourse => ({ key: c.key, name: joined(c.club, c.course, " · "), place: joined(c.city, c.state, ", "), cls: c.cls, flags: c.flags }));
  const notAdded = l.notAdded.map((c): NotAddedCourse => ({ key: c.key, cls: c.cls, flags: c.flags }));
  return { run, rows: l.rows, added, already: l.already.length, notAdded };
}

export interface BulkLine {
  matched: number;
  already: number;
  notRunnable: number;
  add: number;
  remaining: number;
  confirm: string;
  rows: number;
  dryRun: boolean;
  sample: { key: string; club: string | null; course: string | null; city: string | null; state: string | null }[];
}

function parseSample(v: unknown): BulkLine["sample"][number] | null {
  if (!isObj(v) || !goodKey(v.key)) return null;
  const [club, course, city, state] = [v.club, v.course, v.city, v.state].map(cleanName);
  if ([club, course, city, state].includes(undefined)) return null;
  return { key: v.key, club: club as string | null, course: course as string | null, city: city as string | null, state: state as string | null };
}

/** The bulk answer from the tool's stdout; null for anything but exactly one valid line of the expected kind (preview or real add). `namesWritten` is not read. */
export function parseBulkLine(stdout: string, expectDryRun: boolean): BulkLine | null {
  const v = oneObject(stdout);
  if (v === null || v.bulk !== 1) return null;
  const { matched, already, notRunnable, add, remaining, rows } = v;
  if (!count(matched) || !count(already) || !count(notRunnable) || !count(add) || !count(remaining) || !count(rows)) return null;
  if (matched !== already + notRunnable + add + remaining || add > MAX_BULK) return null;
  if (typeof v.confirm !== "string" || !SHA.test(v.confirm) || v.dryRun !== expectDryRun) return null;
  if (!Array.isArray(v.sample) || v.sample.length > MAX_BULK_SAMPLE || v.sample.length > add) return null;
  const sample = v.sample.map(parseSample);
  if (sample.some((x) => x === null)) return null;
  return { matched, already, notRunnable, add, remaining, confirm: v.confirm, rows, dryRun: expectDryRun, sample: sample as BulkLine["sample"] };
}

export function toBulkResponse(run: string, l: BulkLine): BulkResponse {
  const sample = l.sample.map((c) => ({ key: c.key, name: joined(c.club, c.course, " · "), place: joined(c.city, c.state, ", ") }));
  return { run, matched: l.matched, already: l.already, cannotRun: l.notRunnable, add: l.add, remaining: l.remaining, confirm: l.confirm, sample, rows: l.rows, dryRun: l.dryRun };
}

// ---- refusal --------------------------------------------------------------------------------------

export const SELECTION_CHANGED_SENTENCE = "The matching courses or the list changed after the preview. Open the preview again.";
export const LIST_TOO_LONG_SENTENCE = "This would make the list too long for the board to show course names. Choose a narrower filter.";
export const BULK_OLD_SENTENCE = "This run's pipeline code has no bulk add yet.";
export const QUERY_EMPTY_SENTENCE = "Type a name with letters or digits, or leave the name empty and choose a state.";
export const STATE_OLD_SENTENCE = "This run's pipeline code cannot search by state alone yet. Type a name too.";

// The two last reasons are what an OLD tool's argument parser prints (`_Parser.error`: the "required" check of its `add --key` and `search --query`
// arguments fires before the unknown bulk arguments are looked at). The new tool makes both arguments optional, so it never prints them.
const KNOWN_REASONS: [string, string][] = [
  ["selection changed since the preview (nothing written)", SELECTION_CHANGED_SENTENCE],
  ["list too long for the names file (nothing written)", LIST_TOO_LONG_SENTENCE],
  ["the following arguments are required: --key", BULK_OLD_SENTENCE],
  ["the following arguments are required: --query", STATE_OLD_SENTENCE],
  ["query is empty", QUERY_EMPTY_SENTENCE],
  ["id secret not available", ID_SECRET_SENTENCE],
  ["work list changed while adding", CHANGED_SENTENCE],
];

/** Exit code 2 and a stderr line that starts with the prefix is a refusal: a fixed sentence (the tool's own text is never passed on). Else null. */
export function refusalSentence(code: number | null, stderr: string): string | null {
  if (code !== 2) return null;
  const line = stderr.split("\n").find((l) => l.startsWith(REFUSED_PREFIX));
  if (line === undefined) return null;
  const reason = line.slice(REFUSED_PREFIX.length).trim();
  return KNOWN_REASONS.find(([r]) => reason === r)?.[1] ?? GENERIC_REFUSAL;
}
