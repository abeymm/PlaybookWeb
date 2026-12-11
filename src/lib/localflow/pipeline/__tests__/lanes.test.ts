import { describe, it, expect } from "vitest";
import { buildBoard, isInterrupted, type BoardInput, type Facts } from "../lanes";
import { parseRunFile, parseMarker, type RunFile, type Marker } from "../runfile";
import type { LedgerRow } from "../ledger";
import { K1, K2, K3, T0, T1, T2, runFileJson, marker } from "./helpers";

const run = (over: Record<string, unknown> = {}): RunFile => parseRunFile(runFileJson(over)) as RunFile;
const mk = (key: string, over: Record<string, unknown> = {}): Marker => parseMarker(marker(key, over)) as Marker;
const row = (key: string, over: Partial<LedgerRow> = {}): LedgerRow => ({
  key, attempt: 1, started: T1, ended: T2, seconds: 600, status: "ok", failureClass: null, ...over,
});
const facts = (key: string): Facts => ({
  name: `N-${key.slice(0, 2)}`, state: "AZ", stages: [{ name: "seed", state: "running", seconds: null }],
  holes: { expected: 18, done: [1], kept: [], lastHole: 1, lastKeptHole: null },
});
const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const input = (o: Partial<BoardInput>): BoardInput => ({ run: run(), rows: [], markers: [], driverAlive: true, now: NOW, facts, ...o });

describe("buildBoard with a run file", () => {
  it("a marker makes the course Current, even with a failed row (retry)", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1] }), rows: [row(K1, { status: "failed", attempt: 1 })], markers: [mk(K1, { attempt: 2 })] }));
    expect(b.current).toHaveLength(1);
    expect(b.current[0]).toMatchObject({ key: K1, attempt: 2, stalled: false, elapsedSeconds: 1200, name: "N-11" });
    expect(b.completed).toEqual([]);
    expect(b.pending).toEqual([]);
  });
  it("a marker with a dead driver is stalled; elapsed is never negative", () => {
    const b = buildBoard(input({ driverAlive: false, markers: [mk(K1, { started: "2026-12-10T23:59:00+00:00" })] }));
    expect(b.current[0]).toMatchObject({ stalled: true, elapsedSeconds: 0 });
  });
  it("pending: position, no prior attempts", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1, K2] }) }));
    expect(b.pending).toEqual([
      expect.objectContaining({ key: K1, position: 1, priorAttempts: 0, lastPriorStatus: null }),
      expect.objectContaining({ key: K2, position: 2 }),
    ]);
    expect(b.counts).toMatchObject({ toRun: 2, pending: 2, current: 0 });
  });
  it("failed in an earlier start and in toRun again is Pending with prior attempts", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1] }), rows: [row(K1, { started: T0, ended: T0, status: "failed", failureClass: "timeout" })] }));
    expect(b.pending?.[0]).toMatchObject({ key: K1, priorAttempts: 1, lastPriorStatus: "failed", lastPriorFailureClass: "timeout" });
    expect(b.completed).toEqual([]);
  });
  it("failed this start, no marker, driver alive, in toRun: Completed with mayRetry", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1] }), rows: [row(K1, { status: "failed" })] }));
    expect(b.completed[0]).toMatchObject({ key: K1, status: "failed", thisStart: true, mayRetry: true, retryOnResume: false });
    expect(b.pending).toEqual([]);
  });
  it("same with a dead driver: retryOnResume", () => {
    const b = buildBoard(input({ driverAlive: false, run: run({ toRun: [K1] }), rows: [row(K1, { status: "failed" })] }));
    expect(b.completed[0]).toMatchObject({ mayRetry: false, retryOnResume: true });
  });
  it("done in an earlier start and not in toRun: Completed, thisStart false", () => {
    const b = buildBoard(input({ rows: [row(K1, { started: T0, ended: T0 })] }));
    expect(b.completed[0]).toMatchObject({ key: K1, thisStart: false, mayRetry: false });
  });
  it("the newest row per key wins", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1] }), rows: [row(K1, { status: "failed", attempt: 1 }), row(K1, { status: "ok", attempt: 2 })] }));
    expect(b.completed).toHaveLength(1);
    expect(b.completed[0]).toMatchObject({ status: "ok", attempt: 2, mayRetry: false });
  });
  it("unknown status is Completed and counted as other", () => {
    const b = buildBoard(input({ rows: [row(K1, { status: "weird" })] }));
    expect(b.completed[0].status).toBe("weird");
    expect(b.counts).toMatchObject({ ok: 0, failed: 0, skipped: 0, other: 1 });
  });
  it("a skipped key with no ledger row becomes a Completed skip", () => {
    const b = buildBoard(input({ run: run({ skipped: [{ key: K3, reason: "needs-seed" }] }) }));
    expect(b.completed[0]).toMatchObject({ key: K3, status: "skipped", failureClass: "needs-seed", attempt: 0, thisStart: true, endedAt: null });
    expect(b.counts.skipped).toBe(1);
  });
  it("a row with an unparsable time is not from this start", () => {
    const b = buildBoard(input({ run: run({ toRun: [K1] }), rows: [row(K1, { started: "garbage" })] }));
    expect(b.pending).toHaveLength(1);
  });
  it("orders completed newest first, null last; current by start", () => {
    const b = buildBoard(input({
      rows: [row(K1, { ended: T0 }), row(K2, { ended: T2 }), row(K3, { ended: null })],
      markers: [mk("a".repeat(8) + "-1111-4111-8111-111111111111", { started: T2 }), mk("b".repeat(8) + "-1111-4111-8111-111111111111", { started: T0 })],
    }));
    expect(b.completed.map((c) => c.key)).toEqual([K2, K1, K3]);
    expect(b.current.map((c) => c.startedAt)).toEqual([T0, T2]);
  });
  it("eta uses ok rows of this start", () => {
    const b = buildBoard(input({
      run: run({ toRun: [K1, K2], workers: 2 }),
      rows: [row(K1, { seconds: 100 }), row(K2, { seconds: 300 }), row(K3, { seconds: 9999, started: T0 })],
      markers: [mk("a".repeat(8) + "-1111-4111-8111-111111111111")],
    }));
    expect(b.eta).toEqual({ meanOkSeconds: 200, remainingSeconds: (0 + 1) * 200 / 2 });
  });
  it("eta is null without ok rows or workers", () => {
    expect(buildBoard(input({ run: run({ toRun: [K1] }) })).eta).toEqual({ meanOkSeconds: null, remainingSeconds: null });
    const b = buildBoard(input({ run: run({ workers: null }), rows: [row(K1)] }));
    expect(b.eta).toEqual({ meanOkSeconds: 600, remainingSeconds: null });
  });
});

describe("buildBoard without a run file", () => {
  it("pending is null and counts are null; ledger keys are Completed", () => {
    const b = buildBoard(input({ run: null, rows: [row(K1, { status: "failed" }), row(K2)] }));
    expect(b.pending).toBeNull();
    expect(b.counts).toMatchObject({ toRun: null, pending: null, ok: 1, failed: 1 });
    expect(b.completed.find((c) => c.key === K1)).toMatchObject({ thisStart: false, mayRetry: false, retryOnResume: false });
    expect(b.eta).toEqual({ meanOkSeconds: null, remainingSeconds: null });
  });
  it("a marker is Current, stalled, with no stages", () => {
    const b = buildBoard(input({ run: null, markers: [mk(K1)] }));
    expect(b.current[0]).toMatchObject({ key: K1, stalled: true, stages: [] });
  });
  it("an empty run folder gives an empty board", () => {
    const b = buildBoard(input({ run: null }));
    expect(b).toMatchObject({ pending: null, current: [], completed: [] });
  });
});

describe("interrupted rows", () => {
  it("isInterrupted is failed plus interrupted only", () => {
    expect(isInterrupted("failed", "interrupted")).toBe(true);
    for (const [s, f] of [["failed", "timeout"], ["ok", "interrupted"], ["failed", null], ["other", "interrupted"]] as const) expect(isInterrupted(s, f)).toBe(false);
  });
  it("a cut-off course is counted in interrupted, not in failed; raw values stay", () => {
    const rows = [row(K1, { status: "failed", failureClass: "interrupted" }), row(K2, { status: "failed", failureClass: "timeout" }), row(K3)];
    const b = buildBoard(input({ driverAlive: false, run: run({ toRun: [K1, K2, K3] }), rows }));
    expect(b.counts).toMatchObject({ ok: 1, failed: 1, interrupted: 1 });
    const c = b.completed.find((x) => x.key === K1);
    expect(c).toMatchObject({ status: "failed", failureClass: "interrupted", interrupted: true, retryOnResume: true });
    expect(b.completed.find((x) => x.key === K2)?.interrupted).toBe(false);
    expect(b.completed.find((x) => x.key === K3)?.interrupted).toBe(false);
  });
  it("a pending course whose last earlier attempt was cut off says so", () => {
    const old = { started: T0, ended: T0 };
    const b = buildBoard(input({
      run: run({ toRun: [K1, K2] }),
      rows: [row(K1, { ...old, status: "failed", failureClass: "interrupted" }), row(K2, { ...old, status: "failed", failureClass: "timeout" })],
    }));
    expect(b.pending?.map((p) => p.lastPriorInterrupted)).toEqual([true, false]);
  });
  it("skipped and run-less boards carry interrupted false and a zero count", () => {
    const b = buildBoard(input({ run: run({ toRun: [], skipped: [{ key: K1, reason: "x" }] }) }));
    expect(b.completed[0].interrupted).toBe(false);
    expect(b.counts.interrupted).toBe(0);
  });
});
