import { describe, expect, it } from "vitest";
import type { BoardResponse, CompletedItem, QcFindingRow, RunListItem } from "../types";
import {
  completedBucket,
  coursePollMs,
  courseHref,
  groupQcFindings,
  timingFacts,
  completedCounts,
  filterCompleted,
  formatDuration,
  capRows,
  holeCells,
  mapFacts,
  localTime,
  pickDefaultRun,
  pollMs,
  shortKey,
  stageClass,
} from "../format";

const run = (over: Partial<RunListItem>): RunListItem => ({
  id: "a",
  hasRunFile: true,
  hasLedger: true,
  startedAt: null,
  changedAt: null,
  live: false,
  ...over,
});

const done = (status: string): CompletedItem => ({
  key: "k",
  name: null,
  state: null,
  status,
  failureClass: null,
  attempt: 1,
  endedAt: null,
  seconds: null,
  thisStart: true,
  mayRetry: false,
  retryOnResume: false,
});

describe("formatDuration", () => {
  it("formats seconds, minutes, hours", () => {
    expect(formatDuration(45)).toBe("45s");
    expect(formatDuration(725)).toBe("12m 05s");
    expect(formatDuration(3780)).toBe("1h 03m");
  });
  it("handles null, negative, fractions", () => {
    expect(formatDuration(null)).toBe("–");
    expect(formatDuration(-3)).toBe("0s");
    expect(formatDuration(59.6)).toBe("1m 00s");
    expect(formatDuration(0)).toBe("0s");
  });
});

describe("shortKey", () => {
  it("takes the first 8 characters", () => {
    expect(shortKey("0123456789abcdef")).toBe("01234567");
    expect(shortKey("abc")).toBe("abc");
  });
});

describe("localTime", () => {
  it("returns a dash for null or garbage", () => {
    expect(localTime(null)).toBe("–");
    expect(localTime("not a date")).toBe("not a date");
  });
  it("formats a valid ISO string to non-empty text", () => {
    const t = localTime("2026-12-01T10:30:00Z");
    expect(t.length).toBeGreaterThan(4);
    expect(t).not.toBe("–");
  });
});

describe("pickDefaultRun", () => {
  const runs = [
    run({ id: "old", changedAt: "2026-01-01T00:00:00Z" }),
    run({ id: "new", changedAt: "2026-03-01T00:00:00Z" }),
    run({ id: "live", changedAt: "2026-02-01T00:00:00Z", live: true }),
  ];
  it("prefers the wanted id when listed", () => {
    expect(pickDefaultRun(runs, "old")).toBe("old");
  });
  it("falls back to the first live run", () => {
    expect(pickDefaultRun(runs, "missing")).toBe("live");
    expect(pickDefaultRun(runs, null)).toBe("live");
  });
  it("falls back to newest changedAt, nulls last", () => {
    const none = [run({ id: "x" }), run({ id: "y", changedAt: "2026-03-01T00:00:00Z" }), run({ id: "z", changedAt: "2026-01-01T00:00:00Z" })];
    expect(pickDefaultRun(none, null)).toBe("y");
  });
  it("returns the first when all changedAt are null, and null when empty", () => {
    expect(pickDefaultRun([run({ id: "p" }), run({ id: "q" })], null)).toBe("p");
    expect(pickDefaultRun([], "a")).toBeNull();
  });
});

describe("pollMs", () => {
  const board = (live: boolean, current: number): Pick<BoardResponse, "run" | "current"> =>
    ({ run: { live }, current: new Array(current).fill(0) }) as unknown as Pick<BoardResponse, "run" | "current">;
  it("is fast when live or a current card exists", () => {
    expect(pollMs(board(true, 0))).toBe(2000);
    expect(pollMs(board(false, 1))).toBe(2000);
  });
  it("is slow otherwise, including no board", () => {
    expect(pollMs(board(false, 0))).toBe(10000);
    expect(pollMs(null)).toBe(10000);
  });
});

describe("completed filter", () => {
  const items = [done("ok"), done("ok"), done("failed"), done("skipped"), done("weird")];
  it("buckets statuses", () => {
    expect(completedBucket("ok")).toBe("ok");
    expect(completedBucket("failed")).toBe("failed");
    expect(completedBucket("skipped")).toBe("skipped");
    expect(completedBucket("weird")).toBe("other");
  });
  it("counts and filters", () => {
    expect(completedCounts(items)).toEqual({ all: 5, ok: 2, failed: 1, skipped: 1, other: 1 });
    expect(filterCompleted(items, "all")).toHaveLength(5);
    expect(filterCompleted(items, "ok")).toHaveLength(2);
    expect(filterCompleted(items, "other")[0].status).toBe("weird");
  });
});

describe("holeCells", () => {
  it("covers 1..18 by default", () => {
    const cells = holeCells({ expected: null, done: [1, 2], kept: [3] });
    expect(cells).toHaveLength(18);
    expect(cells[0]).toEqual({ number: 1, state: "done" });
    expect(cells[2]).toEqual({ number: 3, state: "kept" });
    expect(cells[3]).toEqual({ number: 4, state: "empty" });
  });
  it("uses expected when larger or smaller", () => {
    expect(holeCells({ expected: 9, done: [], kept: [] })).toHaveLength(9);
    expect(holeCells({ expected: 27, done: [], kept: [] })).toHaveLength(27);
  });
  it("grows to the highest hole seen", () => {
    expect(holeCells({ expected: 9, done: [12], kept: [] })).toHaveLength(12);
  });
  it("done wins when a hole is in both lists", () => {
    expect(holeCells({ expected: 3, done: [2], kept: [2] })[1].state).toBe("done");
  });
});

describe("holeCells cap", () => {
  it("never makes more than 99 cells", () => {
    expect(holeCells({ expected: 5000, done: [], kept: [] })).toHaveLength(99);
    expect(holeCells({ expected: 9, done: [400], kept: [] })).toHaveLength(99);
  });
});

describe("capRows", () => {
  it("caps and counts the rest", () => {
    const items = Array.from({ length: 205 }, (_, i) => i);
    expect(capRows(items, 200)).toEqual({ shown: items.slice(0, 200), more: 5 });
    expect(capRows([1, 2], 200)).toEqual({ shown: [1, 2], more: 0 });
  });
});

describe("stageClass", () => {
  it("maps each known state to a distinct class", () => {
    const states = ["done", "running", "waiting", "skipped", "off"] as const;
    const classes = states.map((s) => stageClass(s));
    expect(new Set(classes).size).toBe(5);
    expect(stageClass("running")).toContain("animate-pulse");
  });
  it("gives an unknown state a neutral class", () => {
    expect(stageClass("mystery")).toBe(stageClass("waiting"));
  });
});

describe("mapFacts", () => {
  it("joins styled counts, also-line, centerline and confidence", () => {
    const lines = mapFacts({
      styled: { green: 1, bunker: 3 },
      unstyled: [{ cls: "baseRough", count: 1 }, { cls: "building", count: 32 }],
      centerlineSource: "model",
      lowest: { cls: "tee", value: 0.456 },
    });
    expect(lines).toEqual(["bunker 3, green 1", "also: baseRough 1, building 32", "centerline: model", "lowest confidence 0.46 (tee)"]);
  });
  it("shows none and unknown", () => {
    expect(mapFacts({ styled: {}, unstyled: [], centerlineSource: null, lowest: null })).toEqual(["no shapes", "centerline: none", "confidence: none"]);
  });
});

describe("courseHref", () => {
  it("builds the drill-down url", () => {
    expect(courseHref("run-1", "abc")).toBe("/local/pipeline/course/abc?run=run-1");
  });
  it("encodes a run id with a slash", () => {
    expect(courseHref("premium/run", "abc")).toBe("/local/pipeline/course/abc?run=premium%2Frun");
  });
  it("adds the hole when given", () => {
    expect(courseHref("premium/run", "abc", 7)).toBe("/local/pipeline/course/abc?run=premium%2Frun&hole=7");
  });
  it("encodes the key", () => {
    expect(courseHref("r", "a b")).toBe("/local/pipeline/course/a%20b?run=r");
  });
});

describe("timingFacts", () => {
  it("orders known steps first, then the rest alphabetically, and strips _s", () => {
    expect(timingFacts({ zeta_s: 2, conf_s: 0.25, infer_s: 0.7, fetch_s: 1.7, alpha_s: 3 })).toBe(
      "fetch 1.7s · infer 0.7s · conf 0.3s · alpha 3.0s · zeta 2.0s",
    );
  });
  it("is empty without timings", () => {
    expect(timingFacts({})).toBe("");
  });
  it("keeps a key without the suffix", () => {
    expect(timingFacts({ model: 1 })).toBe("model 1.0s");
  });
});

describe("groupQcFindings", () => {
  const f = (tier: string, code: string): QcFindingRow => ({ tier, code, hole: null, evidence: null });
  it("groups by tier in the given order", () => {
    const g = groupQcFindings([f("FAIL", "a"), f("FAIL", "b"), f("MAJOR", "c"), f("MINOR", "d")]);
    expect(g.map((x) => x.tier)).toEqual(["FAIL", "MAJOR", "MINOR"]);
    expect(g[0].items.map((i) => i.code)).toEqual(["a", "b"]);
  });
  it("starts a new group when a tier comes back later", () => {
    expect(groupQcFindings([f("A", "1"), f("B", "2"), f("A", "3")]).map((x) => x.tier)).toEqual(["A", "B", "A"]);
  });
  it("returns nothing for no findings", () => {
    expect(groupQcFindings([])).toEqual([]);
  });
});

describe("coursePollMs", () => {
  it("polls fast only for a current course of a live run", () => {
    expect(coursePollMs({ run: { live: true }, lane: "current" })).toBe(2000);
    expect(coursePollMs({ run: { live: true }, lane: "completed" })).toBe(10000);
    expect(coursePollMs({ run: { live: false }, lane: "current" })).toBe(10000);
    expect(coursePollMs(null)).toBe(10000);
  });
});
