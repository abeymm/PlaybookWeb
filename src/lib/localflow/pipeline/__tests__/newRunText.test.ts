import { describe, it, expect } from "vitest";
import { defaultTemplate, folderPrefill, planLines, NO_TEMPLATE_TEXT, RETRY_TEXT } from "../newRunText";
import type { NewRunPlan, RunListEntry } from "../types";

const plan = (over: Partial<NewRunPlan> = {}): NewRunPlan => ({
  ok: true, run: "grp/n1", steps: ["seed", "generate"], workers: 3, timeoutMin: null, pictureYear: null, notCopied: [], freeGiB: 12.5, retry: false, token: "a".repeat(64), upload: { on: false, removeLocal: false }, ...over,
});
const entry = (id: string, canCopy: boolean): RunListEntry => ({ id, hasRunFile: true, hasLedger: true, startedAt: null, changedAt: null, live: false, workers: 2, canCopy, upload: { on: false, removeLocal: false } });

describe("planLines", () => {
  it("plain lines for a small plan", () => {
    expect(planLines(plan())).toEqual(["New run: grp/n1", "Steps: seed, generate", "Workers: 3", "Free disk: 12.5 GiB"]);
  });
  it("every optional line when present; no separate optional-steps line", () => {
    const l = planLines(plan({ steps: ["seed", "cutout"], timeoutMin: 90, pictureYear: "2022", notCopied: ["limit", "shards"], retry: true }));
    expect(l.filter((x) => x.startsWith("Steps:"))).toEqual(["Steps: seed, cutout"]);
    expect(l.some((x) => x.startsWith("Optional"))).toBe(false);
    expect(l).toContain("Time limit per course: 90 minutes");
    expect(l).toContain("Picture year: 2022 (fixed for this run)");
    expect(l).toContain("Not copied: the course limit");
    expect(l).toContain("Not copied: the shard filter");
    expect(l).toContain(RETRY_TEXT);
  });
  it("leaves out the disk line when it is unknown", () => expect(planLines(plan({ freeGiB: null })).some((x) => x.startsWith("Free disk"))).toBe(false));
});

describe("prefill", () => {
  it("folder is the first segment of a two-segment id, else empty", () => {
    expect(folderPrefill("grp/a")).toBe("grp");
    expect(folderPrefill("a")).toBe("");
  });
  it("default template is the open run when usable, else the first usable, else null", () => {
    const runs = [entry("x", false), entry("y", true), entry("z", true)];
    expect(defaultTemplate(runs, "z")).toBe("z");
    expect(defaultTemplate(runs, "x")).toBe("y");
    expect(defaultTemplate(runs, null)).toBe("y");
    expect(defaultTemplate([entry("x", false)], "x")).toBeNull();
    expect(NO_TEMPLATE_TEXT).toContain("No run with a usable start record");
  });
});
