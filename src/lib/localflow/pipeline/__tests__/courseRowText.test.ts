import { describe, it, expect } from "vitest";
import { COURSE_FILTERS, courseFilterCounts, courseNotes, effectiveCourseFilter, filterCourses, statusLabel, visibleFilters } from "../courseRowText";
import type { CourseRow, CourseStatus } from "../types";
import { K1 } from "./helpers";

const r = (status: CourseStatus, over: Partial<CourseRow> = {}): CourseRow => ({
  key: K1, name: null, state: null, status, detail: null, attempt: null, endedAt: null, seconds: null, position: null,
  thisStart: true, mayRetry: false, retryOnResume: false, priorAttempts: 0, priorInterrupted: false, worklistClass: null, rerunFrom: null, ...over,
});

describe("courseNotes: run again", () => {
  it("a row whose newest result was a run again says from which step", () => {
    expect(courseNotes(r("done", { rerunFrom: "greens" }), true)).toEqual(["run again from greens"]);
    expect(courseNotes(r("failed", { detail: "timeout", rerunFrom: "qc" }), true)).toContain("run again from qc");
    expect(courseNotes(r("done"), true)).toEqual([]);
  });
});

describe("statusLabel", () => {
  it("is plain words per status", () => {
    const want: Record<CourseStatus, string> = {
      running: "Running", pending: "Pending", done: "Done", failed: "Failed", cutOff: "Cut off", skipped: "Skipped", other: "Other",
      notInThisStart: "In the list, not in this start",
    };
    for (const [s, label] of Object.entries(want)) expect(statusLabel(s as CourseStatus)).toBe(label);
  });
});

describe("filters", () => {
  const rows = [r("done"), r("done"), r("failed"), r("running")];
  it("counts per filter, All is the total", () => {
    expect(courseFilterCounts(rows)).toMatchObject({ all: 4, running: 1, pending: 0, done: 2, failed: 1, cutOff: 0, skipped: 0, other: 0, notInThisStart: 0 });
  });
  it("hides a zero-count button except All", () => {
    expect(visibleFilters(courseFilterCounts(rows))).toEqual(["all", "running", "done", "failed"]);
    expect(visibleFilters(courseFilterCounts([]))).toEqual(["all"]);
  });
  it("lists the filters in a fixed order", () => {
    expect(COURSE_FILTERS.map((f) => f.id)).toEqual(["all", "running", "pending", "done", "failed", "cutOff", "skipped", "other", "notInThisStart"]);
  });
  it("falls back to all when the chosen filter has no rows left", () => {
    const c = courseFilterCounts(rows);
    expect(effectiveCourseFilter("failed", c)).toBe("failed");
    expect(effectiveCourseFilter("pending", c)).toBe("all");
  });
  it("filters rows", () => {
    expect(filterCourses(rows, "done")).toHaveLength(2);
    expect(filterCourses(rows, "all")).toHaveLength(4);
  });
});

describe("courseNotes", () => {
  it("failed: class and retry hints", () => {
    expect(courseNotes(r("failed", { detail: "timeout", mayRetry: true }), true)).toEqual(["timeout", "may retry"]);
    expect(courseNotes(r("failed", { detail: "timeout", retryOnResume: true }), true)).toEqual(["timeout", "retries on resume"]);
  });
  it("cut off: continues on resume only when resumable", () => {
    expect(courseNotes(r("cutOff"), true)).toEqual(["continues on resume"]);
    expect(courseNotes(r("cutOff"), false)).toEqual([]);
  });
  it("pending: earlier attempts", () => {
    expect(courseNotes(r("pending", { priorAttempts: 2, detail: "timeout" }), true)).toEqual(["failed before ×2", "last failure: timeout"]);
    expect(courseNotes(r("pending", { priorAttempts: 1, priorInterrupted: true, detail: "interrupted" }), true)).toEqual(["continues from its finished holes"]);
    expect(courseNotes(r("pending"), true)).toEqual([]);
  });
  it("not in this start: no note for RUN or no class (the status says it)", () => {
    expect(courseNotes(r("notInThisStart", { worklistClass: "RUN" }), true)).toEqual([]);
    expect(courseNotes(r("notInThisStart"), true)).toEqual([]);
  });
  it("not in this start: a class that is not RUN is said in plain words", () => {
    expect(courseNotes(r("notInThisStart", { worklistClass: "RUN-degraded" }), true)).toEqual(["can run with gaps"]);
    expect(courseNotes(r("notInThisStart", { worklistClass: "SKIP-needs-seed" }), true)).toEqual(["cannot run: seed points missing"]);
    expect(courseNotes(r("notInThisStart", { worklistClass: "OTHER-X" }), true)).toEqual(["OTHER-X"]);
  });
  it("skipped and other show their detail; earlier start is noted", () => {
    expect(courseNotes(r("skipped", { detail: "needs-seed" }), true)).toEqual(["needs-seed"]);
    expect(courseNotes(r("other", { detail: "weird" }), true)).toEqual(["weird"]);
    expect(courseNotes(r("done", { thisStart: false }), true)).toEqual(["from an earlier start"]);
  });
});
