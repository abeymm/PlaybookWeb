import fs from "node:fs";
import { startToken } from "../control";
import os from "node:os";
import path from "node:path";

export const K1 = "11111111-1111-4111-8111-111111111111";
export const K2 = "22222222-2222-4222-8222-222222222222";
export const K3 = "33333333-3333-4333-8333-333333333333";
export const V1 = "FAKE-VENDOR-1";
export const V2 = "FAKE-VENDOR-2";
export const V3 = "FAKE-VENDOR-3";
/** The seed stage's long id: a different value from the ledger id. */
export const LONG1 = "FAKE-LONG-ID-0001-ABCDEF";

export const T0 = "2026-12-10T23:00:00.000000+00:00";
export const T1 = "2026-12-10T23:10:00.000000+00:00";
export const T2 = "2026-12-10T23:20:00.000000+00:00";

export function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "pipeline-fixture-"));
}

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

export function runFileJson(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema: 1, startedAt: T1, pid: 4242, host: "test-host", gitCommit: "61dd85a105d6".padEnd(40, "0"), pass: null,
    worklist: null, filters: {}, workers: 2, timeoutSeconds: 7200, stagesArg: "seed,generate,osmfill",
    courseRunFlags: ["--read-stats"],
    stageOrder: ["seed", "generate", "osmfill", "cutout"], optionalStages: ["cutout"], defaultStages: ["seed", "generate"],
    toRun: [], skipped: [], counts: { toRun: 0, skipped: 0 },
    ...over,
  };
}

export function ledgerRow(key: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    key, golfapiId: V1, attempt: 1, started: T1, ended: T2, seconds: 600, exitCode: 0, status: "ok", failureClass: null,
    stageSeconds: {}, host: "test-host", ...over,
  };
}

export interface RunSpec {
  run?: Record<string, unknown> | string;
  /** Raw text wins over rows. */
  ledgerText?: string;
  ledger?: Record<string, unknown>[];
  markers?: Record<string, Record<string, unknown>>;
  timing?: Record<string, unknown>;
  holes?: Record<string, string[]>;
  logs?: Record<string, string>;
  files?: Record<string, string>;
}

/** Build a tiny run tree under root/id from code. Hole files are `{}`. */
export function makeRun(root: string, id: string, spec: RunSpec): string {
  const dir = path.join(root, id);
  fs.mkdirSync(dir, { recursive: true });
  if (spec.run !== undefined) put(path.join(dir, "state", "run.json"), typeof spec.run === "string" ? spec.run : JSON.stringify(spec.run));
  const text = spec.ledgerText ?? (spec.ledger ? spec.ledger.map((r) => JSON.stringify(r)).join("\n") + "\n" : undefined);
  if (text !== undefined) put(path.join(dir, "state", "ledger.jsonl"), text);
  for (const [k, m] of Object.entries(spec.markers ?? {})) put(path.join(dir, "state", "running", `${k}.json`), JSON.stringify(m));
  for (const [k, t] of Object.entries(spec.timing ?? {})) put(path.join(dir, "runs", k, "timing.json"), JSON.stringify(t));
  for (const [k, names] of Object.entries(spec.holes ?? {})) for (const n of names) put(path.join(dir, "runs", k, "holes", n), "{}");
  for (const [name, t] of Object.entries(spec.logs ?? {})) put(path.join(dir, "logs", name), t);
  for (const [rel, t] of Object.entries(spec.files ?? {})) put(path.join(dir, rel), t);
  return dir;
}

export const marker = (key: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  schema: 1, key, attempt: 1, started: T1, pid: 4243, driverPid: 4242, ...over,
});

export const timingJson = (key: string, stages: Record<string, string>, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  courseKey: key,
  stages: Object.fromEntries(Object.entries(stages).map(([n, ranAt]) => [n, { seconds: 3.5, ranAt }])),
  info: { seed: { golfapiLongId: LONG1, holes: 18, scorecardHoles: 18, tags: { name: "Some Golf Links", "golf:par": "72" } } },
  skipped: {}, total_s: 10, ...extra,
});

/** The confirm token of a plain start (no upload) for the work list hash and run start time of a preview. */
export const startTok = (sha: string, startedAt: string): string => startToken(sha, startedAt, { on: false, removeLocal: false });
