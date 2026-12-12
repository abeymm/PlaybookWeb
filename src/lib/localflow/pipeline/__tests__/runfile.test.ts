import { describe, it, expect } from "vitest";
import { parseRunFile, parseMarker } from "../runfile";
import { K1, K2, runFileJson, marker } from "./helpers";

describe("parseRunFile", () => {
  it("reads the fields the board needs", () => {
    const r = parseRunFile(runFileJson({ toRun: [K1], skipped: [{ key: K2, reason: "needs-seed" }], worklist: { path: "/w.csv", sha256: "abc", rows: 2 }, extra: 1 }));
    expect(r).toMatchObject({
      startedAt: expect.any(String), pid: 4242, host: "test-host", pass: null, workers: 2, stagesArg: "seed,generate,osmfill",
      toRun: [K1], skipped: [{ key: K2, reason: "needs-seed" }], worklist: { path: "/w.csv", sha256: "abc" },
      courseRunFlags: ["--read-stats"], optionalStages: ["cutout"],
    });
  });
  it("returns null for a wrong shape", () => {
    for (const v of [null, 5, "x", [], {}, { startedAt: 5 }, { startedAt: "t", toRun: "no" }]) expect(parseRunFile(v)).toBeNull();
  });
  it("tolerates missing optional parts", () => {
    const r = parseRunFile({ startedAt: "2026-12-10T00:00:00+00:00", toRun: [] });
    expect(r).toMatchObject({ pid: null, host: null, workers: null, stagesArg: null, worklist: null, stageOrder: [], skipped: [], gitCommit: null });
  });
  it("drops non-string toRun entries and a skipped entry without a reason", () => {
    const r = parseRunFile({ startedAt: "t", toRun: [K1, 5, null], skipped: [{ key: K2 }, "x", { key: K1, reason: "r" }] });
    expect(r?.toRun).toEqual([K1]);
    expect(r?.skipped).toEqual([{ key: K2, reason: null }, { key: K1, reason: "r" }]);
  });
});

describe("bad keys", () => {
  it("drops invalid and duplicate keys, first wins", () => {
    const r = parseRunFile({ startedAt: "t", toRun: [K1, "../x", "not a key", K2, K1], skipped: [{ key: "bad key", reason: "r" }, { key: K2, reason: "ok" }] });
    expect(r?.toRun).toEqual([K1, K2]);
    expect(r?.skipped).toEqual([{ key: K2, reason: "ok" }]);
  });
  it("a marker with an invalid key is null", () => {
    expect(parseMarker({ key: "../x", started: "t" })).toBeNull();
  });
});

describe("parseMarker", () => {
  it("reads a marker", () => {
    expect(parseMarker(marker(K1, { attempt: 3 }))).toEqual({ key: K1, attempt: 3, started: expect.any(String), pid: 4243, driverPid: 4242 });
  });
  it("returns null for a wrong shape", () => {
    for (const v of [null, [], {}, { key: K1 }, { key: K1, started: 5 }]) expect(parseMarker(v)).toBeNull();
  });
});

describe("parseRunFile control, launch and ended blocks", () => {
  const launch = { python: "/p/python", script: "/t/golfapi/batch_us.py", cwd: "/t", argv: ["--out-root", "/o", "--", "--x"], env: { CD_A: "1" }, secretEnv: ["PLAYBOOK_ID_SECRET"] };
  const base = { startedAt: "t", toRun: [] };
  it("old run files get version 0, no launch, no ended", () => {
    const r = parseRunFile(base);
    expect(r).toMatchObject({ controlVersion: 0, launch: null, ended: null });
  });
  it("reads a good set of blocks", () => {
    const r = parseRunFile({ ...base, control: { version: 1 }, launch, ended: { at: "2026-12-10T00:00:00Z", reason: "stopped", counts: { ok: 1 } } });
    expect(r?.controlVersion).toBe(1);
    expect(r?.launch).toEqual(launch);
    expect(r?.ended).toEqual({ at: "2026-12-10T00:00:00Z", reason: "stopped" });
  });
  it("control.version must be an integer, else 0", () => {
    for (const v of [1.5, "1", null, -1, {}]) expect(parseRunFile({ ...base, control: { version: v } })?.controlVersion).toBe(0);
    expect(parseRunFile({ ...base, control: "x" })?.controlVersion).toBe(0);
  });
  it("any wrong launch shape makes launch null", () => {
    const bad: Record<string, unknown>[] = [
      { ...launch, python: "" }, { ...launch, script: 5 }, { ...launch, cwd: "" }, { ...launch, argv: "x" }, { ...launch, argv: ["a", 1] },
      { ...launch, env: [] }, { ...launch, env: { A: 1 } }, { ...launch, secretEnv: [1] }, { ...launch, secretEnv: "x" },
      { python: "/p", script: "/s", cwd: "/c" },
    ];
    for (const l of bad) expect(parseRunFile({ ...base, launch: l })?.launch).toBeNull();
    expect(parseRunFile({ ...base, launch: "x" })?.launch).toBeNull();
  });
  it("ended accepts the reason paused", () => {
    expect(parseRunFile({ ...base, ended: { at: "t", reason: "paused" } })?.ended).toEqual({ at: "t", reason: "paused" });
  });
  it("ended needs at and reason strings", () => {
    for (const e of [{ at: "t" }, { reason: "finished" }, { at: 1, reason: "x" }, "x", null]) expect(parseRunFile({ ...base, ended: e })?.ended).toBeNull();
  });
});

describe("run.json rerun", () => {
  it("is read when it has a known step and valid keys; null otherwise", () => {
    expect(parseRunFile(runFileJson({ rerun: { from: "trees", keys: [K1, "../x", 5, K2] } }))?.rerun).toEqual({ from: "trees", keys: [K1, K2] });
    for (const bad of [undefined, null, "trees", { from: "bogus", keys: [K1] }, { from: 5, keys: [K1] }, { keys: [K1] }, { from: "x".repeat(10_000), keys: [K1] }]) {
      expect(parseRunFile(runFileJson({ rerun: bad }))?.rerun).toBeNull();
    }
  });
});
