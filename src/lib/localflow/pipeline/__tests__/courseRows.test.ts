import { describe, it, expect } from "vitest";
import { buildBoard, type BoardInput, type Facts } from "../lanes";
import { buildCourseRows } from "../courseRows";
import { parseRunFile, parseMarker, type RunFile, type Marker } from "../runfile";
import type { LedgerRow } from "../ledger";
import type { WorklistEntry } from "../worklist";
import type { CourseRow } from "../types";
import { K1, K2, K3, T0, T1, T2, runFileJson, marker } from "./helpers";

const K4 = "44444444-4444-4444-8444-444444444444";
const K5 = "55555555-5555-4555-8555-555555555555";
const K6 = "66666666-6666-4666-8666-666666666666";
const K7 = "77777777-7777-4777-8777-777777777777";
const K8 = "88888888-8888-4888-8888-888888888888";

const run = (over: Record<string, unknown> = {}): RunFile => parseRunFile(runFileJson(over)) as RunFile;
const mk = (key: string, over: Record<string, unknown> = {}): Marker => parseMarker(marker(key, over)) as Marker;
const row = (key: string, over: Partial<LedgerRow> = {}): LedgerRow => ({
  key, attempt: 1, started: T1, ended: T2, seconds: 600, status: "ok", failureClass: null, ...over,
});
const facts = (key: string): Facts => ({
  name: `N-${key.slice(0, 2)}`, state: "AZ", stages: [],
  holes: { expected: 18, done: [], kept: [], lastHole: null, lastKeptHole: null },
});
const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const input = (o: Partial<BoardInput>): BoardInput => ({ run: run(), rows: [], markers: [], driverAlive: true, now: NOW, facts, ...o });
const wl = (entries: [string, string | null, string | null][]): Map<string, WorklistEntry> =>
  new Map(entries.map(([k, state, cls]) => [k, { state, vendorId: `VENDORID-${k.slice(0, 2)}`, class: cls }]));
const rowsOf = (i: BoardInput, w: Map<string, WorklistEntry>): { rows: CourseRow[]; b: ReturnType<typeof buildBoard> } => {
  const b = buildBoard(i);
  return { rows: buildCourseRows(b, w, () => null), b };
};
const perStatus = (rows: CourseRow[]): Record<string, number> => {
  const n: Record<string, number> = {};
  for (const r of rows) n[r.status] = (n[r.status] ?? 0) + 1;
  return n;
};

// K1 running (old failed row too), K2 pending, K3 ok, K4 failed, K5 cut off, K6 skipped, K7 other, K8 leftover
const mixed = (): { i: BoardInput; w: Map<string, WorklistEntry> } => ({
  i: input({
    run: run({ toRun: [K1, K2, K3, K4, K5], skipped: [{ key: K6, reason: "needs-seed" }] }),
    rows: [
      row(K1, { started: T0, ended: T0, status: "failed", failureClass: "timeout" }),
      row(K3), row(K4, { status: "failed", failureClass: "no-holes" }),
      row(K5, { status: "failed", failureClass: "interrupted" }), row(K7, { status: "weird" }),
    ],
    markers: [mk(K1, { attempt: 2 })],
  }),
  w: wl([[K1, "AZ", "RUN"], [K2, "AZ", "RUN"], [K3, "AZ", "RUN"], [K4, "AZ", "RUN"], [K5, "AZ", "RUN"], [K6, "AZ", "RUN"], [K7, "AZ", "RUN"], [K8, "NV", "NEEDS_SEED"]]),
});

describe("buildCourseRows", () => {
  it("lists every key exactly once", () => {
    const { i, w } = mixed();
    const { rows } = rowsOf(i, w);
    const keys = rows.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual([K1, K2, K3, K4, K5, K6, K7, K8].sort());
  });
  it("rows per status equal the board counts", () => {
    const { i, w } = mixed();
    const { rows, b } = rowsOf(i, w);
    const n = perStatus(rows);
    expect(n).toEqual({ running: 1, pending: 1, done: 1, failed: 1, cutOff: 1, skipped: 1, other: 1, notInThisStart: 1 });
    expect(n.running).toBe(b.counts.current);
    expect(n.pending).toBe(b.counts.pending);
    expect(n.done).toBe(b.counts.ok);
    expect(n.failed).toBe(b.counts.failed);
    expect(n.cutOff).toBe(b.counts.interrupted);
    expect(n.skipped).toBe(b.counts.skipped);
    expect(n.other).toBe(b.counts.other);
  });
  it("an old failed row plus a running marker is one running row", () => {
    const { i, w } = mixed();
    const { rows } = rowsOf(i, w);
    expect(rows.filter((r) => r.key === K1)).toEqual([expect.objectContaining({ status: "running", attempt: 2, endedAt: null })]);
  });
  it("a list row not in this start with no ledger row is notInThisStart, never pending", () => {
    const { i, w } = mixed();
    const r = rowsOf(i, w).rows.find((x) => x.key === K8);
    expect(r).toMatchObject({ status: "notInThisStart", worklistClass: "NEEDS_SEED", state: "NV", name: null, position: null, thisStart: false });
  });
  it("without a run file rows come from the ledger and markers only", () => {
    const { rows, b } = rowsOf(input({ run: null, rows: [row(K1), row(K2, { status: "failed" })], markers: [mk(K3)] }), new Map());
    expect(b.pending).toBeNull();
    expect(rows.map((r) => r.status).sort()).toEqual(["done", "failed", "running"]);
    expect(rows.some((r) => r.status === "pending" || r.status === "notInThisStart")).toBe(false);
  });
  it("a work list longer than toRun adds notInThisStart rows", () => {
    const { rows } = rowsOf(input({ run: run({ toRun: [K1] }) }), wl([[K1, null, "RUN"], [K2, null, "RUN"], [K3, null, null]]));
    expect(rows.map((r) => [r.key, r.status])).toEqual([[K1, "pending"], [K2, "notInThisStart"], [K3, "notInThisStart"]]);
  });
  it("keeps a ledger key that is no longer in the work list", () => {
    const { rows } = rowsOf(input({ rows: [row(K1)] }), wl([[K2, null, "RUN"]]));
    expect(rows.map((r) => [r.key, r.status])).toEqual([[K2, "notInThisStart"], [K1, "done"]]);
  });
  it("orders running, pending by position, leftovers in list order, then completed as the lane has them", () => {
    const { i, w } = mixed();
    expect(rowsOf(i, w).rows.slice(0, 3).map((r) => r.status)).toEqual(["running", "pending", "notInThisStart"]);
    const { rows, b } = rowsOf(i, w);
    expect(rows.slice(3).map((r) => r.key)).toEqual(b.completed.map((c) => c.key));
  });
  it("carries retry flags, failure class and prior-attempt facts", () => {
    const { i, w } = mixed();
    const { rows } = rowsOf(i, w);
    expect(rows.find((r) => r.key === K4)).toMatchObject({ detail: "no-holes", mayRetry: true, attempt: 1, seconds: 600 });
    expect(rows.find((r) => r.key === K6)).toMatchObject({ detail: "needs-seed" });
    expect(rows.find((r) => r.key === K7)).toMatchObject({ status: "other", detail: "weird" });
    expect(rows.find((r) => r.key === K2)).toMatchObject({ position: 2, priorAttempts: 0 });
  });
  it("makes no leftover row for a work-list key that is not a course key", () => {
    const junk = "J".repeat(300);
    const { rows } = rowsOf(input({ run: run({ toRun: [K1] }) }), wl([[K1, null, "RUN"], ["VENDORID-AAA-111", null, "RUN"], [junk, null, "RUN"], [K2, null, "RUN"]]));
    expect(rows.map((r) => r.key)).toEqual([K1, K2]);
  });
  it("a class that is not a plain label becomes null", () => {
    const { rows } = rowsOf(input({ run: run({ toRun: [] }) }), wl([[K1, null, "X".repeat(10000)], [K2, null, "SKIP-needs-seed"], [K3, null, "RUN-degraded"]]));
    expect(rows.map((r) => r.worklistClass)).toEqual([null, "SKIP-needs-seed", "RUN-degraded"]);
  });
});
