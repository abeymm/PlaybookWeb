import { describe, it, expect } from "vitest";
import { planSummary, startLabel } from "../planText";
import type { PlanResponse } from "../types";

const plan = (over: Partial<PlanResponse> = {}): PlanResponse => ({
  run: "r", sha: "a".repeat(64), startedAt: "2026-12-10T23:10:00+00:00", rows: 10, inScope: 10, done: 4, skipped: 0, beyondLimit: 0, toRun: 6, shown: [], counts: { fresh: 3, failedBefore: 2, cutOff: 1 }, ...over,
});

describe("planText", () => {
  it("singular and plural start label", () => {
    expect(startLabel(1)).toBe("Start 1 course");
    expect(startLabel(7)).toBe("Start 7 courses");
  });
  it("zero-valued optional lines are left out", () => {
    expect(planSummary(plan())).toEqual(["Work list: 10 courses.", "Already done: 4.", "To run now: 6 (new 3, failed before 2, cut off 1)"]);
  });
  it("shows skipped, limit and shard lines when not zero", () => {
    expect(planSummary(plan({ skipped: 2, beyondLimit: 5, inScope: 7, toRun: 0 }))).toEqual([
      "Work list: 10 courses.", "Already done: 4.", "To run now: 0", "Skipped (cannot run): 2", "Held back by the run's limit: 5", "Outside the run's shard filter: 3",
    ]);
  });
});
