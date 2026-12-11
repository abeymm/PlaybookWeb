import { describe, it, expect } from "vitest";
import path from "node:path";
import { getRunsRoot, isValidRunId, runDir, runFilePath, ledgerPath, runningDir, markerPath, timingPath, qcFilePath, holesDir, holeFilePath, logPath, courseNosamPath, finalCoursePath } from "../paths";
import { K1 } from "./helpers";

describe("getRunsRoot", () => {
  it("fails when unset or relative", () => {
    expect(getRunsRoot({}).ok).toBe(false);
    expect(getRunsRoot({ LOCAL_PIPELINE_RUNS_ROOT: "rel/x" }).ok).toBe(false);
  });
  it("resolves an absolute path", () => {
    expect(getRunsRoot({ LOCAL_PIPELINE_RUNS_ROOT: "/a/b/../c" })).toEqual({ ok: true, root: "/a/c" });
  });
});

describe("isValidRunId", () => {
  it.each(["run", "a/b", "premium-run-2026-12-01/run", "a.b_c/d-e"])("accepts %s", (id) => expect(isValidRunId(id)).toBe(true));
  it.each(["", "..", "../x", "a/..", "/abs", "a/b/c", ".hidden", "a/.b", "a//b", "a b", "a\\b", "a/", "x\0y"])("rejects %j", (id) => expect(isValidRunId(id)).toBe(false));
  it("rejects non-strings", () => expect(isValidRunId(5 as unknown as string)).toBe(false));
});

describe("path builders", () => {
  const root = "/data";
  it("builds the layout", () => {
    expect(runDir(root, "a/b")).toBe("/data/a/b");
    expect(runFilePath(root, "a")).toBe("/data/a/state/run.json");
    expect(ledgerPath(root, "a")).toBe("/data/a/state/ledger.jsonl");
    expect(runningDir(root, "a")).toBe("/data/a/state/running");
    expect(markerPath(root, "a", K1)).toBe(path.join("/data/a/state/running", `${K1}.json`));
    expect(timingPath(root, "a", K1)).toBe(path.join("/data/a/runs", K1, "timing.json"));
    expect(holesDir(root, "a", K1)).toBe(path.join("/data/a/runs", K1, "holes"));
    expect(qcFilePath(root, "a", K1)).toBe(path.join("/data/a/runs", K1, "qc.json"));
    expect(() => qcFilePath(root, "a", "../x")).toThrow();
    expect(() => qcFilePath(root, "../x", K1)).toThrow();
    expect(logPath(root, "a", K1, 3)).toBe(path.join("/data/a/logs", `${K1}.attempt3.log`));
  });
  it("throws on a bad id, key or attempt", () => {
    expect(() => runDir(root, "../x")).toThrow();
    expect(() => runDir(root, "/etc")).toThrow();
    expect(() => markerPath(root, "a", "../x")).toThrow();
    expect(() => timingPath(root, "a", "input_cache")).toThrow();
    expect(() => logPath(root, "a", K1, -1)).toThrow();
    expect(() => logPath(root, "a", K1, 1.5)).toThrow();
  });
});

describe("holeFilePath", () => {
  const root = "/data";
  it("is two digits inside the course holes folder", () => {
    expect(holeFilePath(root, "a", K1, 5)).toBe(path.join("/data/a/runs", K1, "holes", "05.json"));
    expect(holeFilePath(root, "a/b", K1, 18)).toBe(path.join("/data/a/b/runs", K1, "holes", "18.json"));
    expect(holeFilePath(root, "a", K1, 99)).toMatch(/99\.json$/);
  });
  it("rejects a bad number, key or run id", () => {
    for (const n of [0, 100, -1, 1.5, Number.NaN, Infinity]) expect(() => holeFilePath(root, "a", K1, n), String(n)).toThrow();
    expect(() => holeFilePath(root, "a", K1, "5" as unknown as number)).toThrow();
    expect(() => holeFilePath(root, "a", "../x", 1)).toThrow();
    expect(() => holeFilePath(root, "../x", K1, 1)).toThrow();
  });
});

describe("courseNosamPath", () => {
  it("is <courseDir>/course_nosam.json", () => {
    expect(courseNosamPath("/r", "a/b", K1)).toBe(`/r/a/b/runs/${K1}/course_nosam.json`);
  });
  it("refuses a bad key or run id", () => {
    expect(() => courseNosamPath("/r", "a", "../x")).toThrow();
    expect(() => courseNosamPath("/r", "../a", K1)).toThrow();
  });
});

describe("finalCoursePath", () => {
  it("is <courseDir>/cache/<key>.json", () => {
    expect(finalCoursePath("/r", "a/b", K1)).toBe(`/r/a/b/runs/${K1}/cache/${K1}.json`);
  });
  it("refuses a bad key or run id", () => {
    expect(() => finalCoursePath("/r", "a", "../x")).toThrow();
    expect(() => finalCoursePath("/r", "../a", K1)).toThrow();
  });
});
