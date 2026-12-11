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
