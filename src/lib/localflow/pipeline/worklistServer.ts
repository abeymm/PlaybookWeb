// worklistServer.ts — SERVER-ONLY: search the course database and add courses to a run's work list by running the Python
// work list tool (the Web never reads the vendor database and never writes the list itself). Only fixed sentences leave
// this file: the tool's own text, paths, ids and the id secret never reach an answer.

import { spawn } from "node:child_process";
import { loadIdSecret } from "@/lib/localflow/bookServer";
import { ADD_BUSY, addInProgress, beginAdd, startInProgress, STARTING } from "./listLocks";
import { planEnv } from "./controlServer";
import { blockerFor, forgetBlocker, toolFactsFor, type PlanRequest, type PlanResult } from "./controlFacts";
import { listRuns, readRun, ctxOf, type ServerOpts } from "./server";
import { isValidRunId } from "./paths";
import type { AddResponse, BulkResponse, SearchResponse } from "./types";
import {
  buildAddSpec, buildBulkSpec, buildSearchSpec, ID_SECRET_SENTENCE, parseAddLine, parseBulkLine, parseSearchLine, refusalSentence, toAddResponse, toBulkResponse, toSearchResponse,
  validateFilter, validateKeys, validateSearch, type BulkInput, type SearchInput, type ToolPaths,
} from "./worklistTool";

type Refused = { ok: false; status: 400 | 404 | 409 | 500; error: string; detail: null };
export type SearchOutcome = { ok: true; search: SearchResponse } | Refused;
export type AddOutcome = { ok: true; add: AddResponse } | Refused;
export type BulkOutcome = { ok: true; bulk: BulkResponse } | Refused;

const SEARCH_TIMEOUT_MS = 20_000;
const ADD_TIMEOUT_MS = 90_000;
export const MAX_BYTES = 1024 * 1024;
const refuse = (status: Refused["status"], error: string): Refused => ({ ok: false, status, error, detail: null });
const NOT_FOUND = refuse(404, "no such run");
const NO_RECORD = "This run has no record of its start, so the console cannot start it again.";
const FAILED = "The work list tool failed.";
const UNREADABLE = "The work list tool gave an answer the console cannot read.";
const TOO_MUCH = "The work list tool printed too much output.";
const ADD_TIMEOUT_TEXT = "Adding took longer than 90 seconds. Check the list before trying again.";
const UNREADABLE_ADD = "The work list tool gave an answer the console cannot read. Check the list before trying again.";
const PREVIEW_TIMEOUT_TEXT = "The preview took longer than 90 seconds.";
const MAX_SEARCHES = 2;
const SEARCH_BUSY = "A search is already running. Try again in a moment.";

/** Run a tool child to its end without blocking the server: no shell, output capped, killed on timeout or overflow. Never throws. */
export function runToolChild(req: PlanRequest): Promise<PlanResult> {
  return new Promise((resolve) => {
    const out = { code: null as number | null, stdout: "", stderr: "", timedOut: false, overflow: false };
    let size = 0;
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(out);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(req.command, req.args, { cwd: req.options.cwd, env: req.options.env as NodeJS.ProcessEnv, shell: false, stdio: ["ignore", "pipe", "pipe"] });
    } catch {
      return resolve(out);
    }
    const timer = setTimeout(() => {
      out.timedOut = true;
      child.kill("SIGKILL");
    }, req.options.timeoutMs);
    const take = (name: "stdout" | "stderr") => (chunk: string): void => {
      if (out.overflow) return;
      size += Buffer.byteLength(chunk);
      if (size > req.options.maxBuffer) {
        out.overflow = true;
        child.kill("SIGKILL");
        return;
      }
      out[name] += chunk;
    };
    child.stdout?.setEncoding("utf8").on("data", take("stdout"));
    child.stderr?.setEncoding("utf8").on("data", take("stderr"));
    child.on("error", finish);
    child.on("close", (code) => {
      out.code = code;
      finish();
    });
  });
}

interface Ready {
  req: (spec: { command: string; args: string[]; cwd: string }, timeoutMs: number) => PlanRequest;
  paths: ToolPaths;
  checked: import("./control").CheckedPaths;
}

/** The checks both actions share: listed run, the recorded start passes the Start path/launch checks, the tool facts, the id secret. */
function prepare(root: string, id: string, opts: ServerOpts | undefined): Ready | Refused {
  if (!isValidRunId(id) || !listRuns(root, opts).some((r) => r.id === id)) return NOT_FOUND;
  const c = ctxOf(opts);
  const run = readRun(root, id);
  if (run === null) return refuse(409, NO_RECORD);
  const blocker = blockerFor(root, id, run, opts ?? {}, c.env, c.now(), true, "start");
  if (blocker !== null || run.launch === null) return refuse(409, blocker ?? "The recorded start command is missing.");
  const facts = toolFactsFor(root, id, run, opts ?? {}, c.env);
  if (typeof facts === "string") return refuse(409, facts);
  const secret = (opts?.loadSecret ?? loadIdSecret)();
  if (!secret) return refuse(409, ID_SECRET_SENTENCE);
  const env = { ...planEnv(c.env, run.launch), PLAYBOOK_ID_SECRET: secret };
  const paths = { worklist: facts.worklist, dbDir: facts.dbDir, toolIsFile: facts.toolIsFile, ownColumns: facts.ownColumns };
  return { paths, checked: facts.checked, req: (s, timeoutMs) => ({ command: s.command, args: s.args, options: { cwd: s.cwd, env, timeoutMs, maxBuffer: MAX_BYTES } }) };
}

/** The refusal or failure of a finished child as a fixed sentence, or null when it ended well (exit 0, in time, within the cap). */
function childFailure(r: PlanResult, timeoutText: string): Refused | null {
  if (r.timedOut) return refuse(500, timeoutText);
  if (r.overflow) return refuse(500, TOO_MUCH);
  const refusal = refusalSentence(r.code, r.stderr);
  if (refusal !== null) return refuse(409, refusal);
  return r.code === 0 ? null : refuse(500, FAILED);
}

async function runTool(opts: ServerOpts | undefined, req: PlanRequest): Promise<PlanResult | Refused> {
  try {
    return await (opts?.runTool ?? runToolChild)(req);
  } catch {
    return refuse(500, FAILED);
  }
}

const isRefused = (v: PlanResult | Refused): v is Refused => "ok" in v;

/** Search the course database by name. Needs no stopped driver. */
export async function searchCourses(root: string, id: string, input: SearchInput, opts?: ServerOpts): Promise<SearchOutcome> {
  const bad = validateSearch(input);
  if (bad !== null) return refuse(400, bad);
  const ready = prepare(root, id, opts);
  if ("ok" in ready) return ready;
  const spec = buildSearchSpec(ready.checked, ready.paths, input);
  if (typeof spec === "string") return refuse(409, spec);
  const gate = searchesRunning();
  if (gate.n >= MAX_SEARCHES) return refuse(409, SEARCH_BUSY);
  gate.n++;
  let res: PlanResult | Refused;
  try {
    res = await runTool(opts, ready.req(spec, SEARCH_TIMEOUT_MS));
  } finally {
    gate.n--;
  }
  if (isRefused(res)) return res;
  const failed = childFailure(res, "The search took longer than 20 seconds.");
  if (failed) return failed;
  const line = parseSearchLine(res.stdout);
  return line === null ? refuse(500, UNREADABLE) : { ok: true, search: toSearchResponse(id, line) };
}

function searchesRunning(): { n: number } {
  const g = globalThis as { __pipelineSearches?: { n: number } };
  return (g.__pipelineSearches ??= { n: 0 });
}

/** Add courses to the run's work list (the tool writes the file). One add at a time per work list. Needs no stopped driver. */
export async function addCourses(root: string, id: string, keys: string[], opts?: ServerOpts): Promise<AddOutcome> {
  const bad = validateKeys(keys);
  if (bad !== null) return refuse(400, bad);
  const ready = prepare(root, id, opts);
  if ("ok" in ready) return ready;
  const spec = buildAddSpec(ready.checked, ready.paths, keys);
  if (typeof spec === "string") return refuse(409, spec);
  if (startInProgress(ready.paths.worklist)) return refuse(409, STARTING);
  if (addInProgress(ready.paths.worklist)) return refuse(409, ADD_BUSY);
  const release = beginAdd(ready.paths.worklist);
  try {
    const res = await runTool(opts, ready.req(spec, ADD_TIMEOUT_MS));
    if (isRefused(res)) return res;
    const failed = childFailure(res, ADD_TIMEOUT_TEXT);
    if (failed) return failed;
    const line = parseAddLine(res.stdout);
    forgetBlocker(root, id);
    return line === null ? refuse(500, UNREADABLE_ADD) : { ok: true, add: toAddResponse(id, line) };
  } finally {
    release();
  }
}

/**
 * Bulk add by a filter (name and/or state), never by keys. "plan" is the preview (the tool writes nothing), "add" is the real add and needs the preview's `confirm`.
 * Both modes take the per-list add lock (one preview or add per list at a time) and run the tool for up to 90 s.
 */
export async function bulkCourses(root: string, id: string, input: BulkInput, mode: "plan" | "add", opts?: ServerOpts): Promise<BulkOutcome> {
  const bad = validateFilter(input.query, input.state);
  if (bad !== null) return refuse(400, bad);
  const ready = prepare(root, id, opts);
  if ("ok" in ready) return ready;
  const spec = buildBulkSpec(ready.checked, ready.paths, input, mode);
  if (typeof spec === "string") return refuse(409, spec);
  if (startInProgress(ready.paths.worklist)) return refuse(409, STARTING);
  if (addInProgress(ready.paths.worklist)) return refuse(409, ADD_BUSY);
  const release = beginAdd(ready.paths.worklist);
  try {
    const res = await runTool(opts, ready.req(spec, ADD_TIMEOUT_MS));
    if (isRefused(res)) return res;
    const failed = childFailure(res, mode === "plan" ? PREVIEW_TIMEOUT_TEXT : ADD_TIMEOUT_TEXT);
    if (failed) return failed;
    if (mode === "add") forgetBlocker(root, id);
    const line = parseBulkLine(res.stdout, mode === "plan");
    const unreadable = refuse(500, mode === "plan" ? UNREADABLE : UNREADABLE_ADD);
    if (line === null || (mode === "add" && line.confirm !== input.confirm)) return unreadable;
    return { ok: true, bulk: toBulkResponse(id, line) };
  } finally {
    release();
  }
}
