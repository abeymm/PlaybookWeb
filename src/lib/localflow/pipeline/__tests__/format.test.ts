import { describe, expect, it } from "vitest";
import type { BoardResponse, CompletedItem, QcFindingRow, RunListItem } from "../types";
import {
  controlButtons,
  pausingText,
  resumeOffer,
  startBlockLine,
  attemptStatusView,
  effectiveFilter,
  fastUntilFor,
  pendingChip,
  resumeLocked,
  resumeRequest,
  attemptLabel,
  completedBucket,
  completedLabel,
  controlFailure,
  courseProgressText,
  pendingPriorNote,
  phaseLabel,
  resumeButtonLabel,
  resumeDialogLabels,
  RESUME_FAST_MS,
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
  stageTitle,
} from "../format";

const run = (over: Partial<RunListItem>): RunListItem => ({
  id: "a",
  hasRunFile: true,
  hasLedger: true,
  startedAt: null,
  changedAt: null,
  live: false,
  workers: null,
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
  interrupted: false,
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
    expect(completedCounts(items)).toEqual({ all: 5, ok: 2, failed: 1, interrupted: 0, skipped: 1, other: 1 });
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

describe("kept stage", () => {
  it("has its own class, the hole grid's kept look", () => {
    expect(stageClass("kept")).toContain("border-emerald-500 text-emerald-700");
    expect(stageClass("kept")).not.toBe(stageClass("waiting"));
  });
  it("its title says kept from an earlier attempt; others keep state and time", () => {
    expect(stageTitle({ name: "seed", state: "kept", seconds: null })).toBe("seed: kept from an earlier attempt");
    expect(stageTitle({ name: "seed", state: "waiting", seconds: null })).toBe("seed: waiting");
    expect(stageTitle({ name: "qc", state: "done", seconds: 65 })).toMatch(/^qc: done, /);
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

describe("interrupted rows", () => {
  const cut = { ...done("failed"), failureClass: "interrupted", interrupted: true };
  it("buckets an interrupted row apart from failed", () => {
    expect(completedBucket("failed", true)).toBe("interrupted");
    expect(completedBucket("failed", false)).toBe("failed");
    expect(completedBucket("failed")).toBe("failed");
  });
  it("counts and filters interrupted rows, never as failed", () => {
    const items = [done("ok"), done("failed"), cut, cut];
    expect(completedCounts(items)).toEqual({ all: 4, ok: 1, failed: 1, interrupted: 2, skipped: 0, other: 0 });
    expect(filterCompleted(items, "failed")).toHaveLength(1);
    expect(filterCompleted(items, "interrupted")).toHaveLength(2);
  });
  it("labels Paused or Stopped, else the raw status", () => {
    expect(completedLabel(cut, true)).toBe("Paused");
    expect(completedLabel(cut, false)).toBe("Stopped");
    expect(completedLabel(done("failed"), true)).toBe("failed");
    expect(completedLabel(done("weird"), false)).toBe("weird");
  });
  it("labels attempt rows the same way", () => {
    expect(attemptLabel({ status: "failed", interrupted: true }, true)).toBe("Paused");
    expect(attemptLabel({ status: "failed", interrupted: true }, false)).toBe("Stopped");
    expect(attemptLabel({ status: "ok", interrupted: false }, true)).toBe("ok");
  });
});

describe("run phase helpers", () => {
  it("phaseLabel", () => {
    expect(phaseLabel("running")).toBe("Running");
    expect(phaseLabel("stopping")).toBe("Stopping");
    expect(phaseLabel("pausing")).toBe("Pausing");
    expect(phaseLabel("paused")).toBe("Paused");
    expect(phaseLabel("stopped")).toBe("Stopped");
    expect(phaseLabel("finished")).toBe("Finished");
    expect(phaseLabel("unknown")).toBe("");
    expect(phaseLabel("something else" as never)).toBe("");
  });
  it("resumeDialogLabels follow the clicked control", () => {
    expect(resumeDialogLabels({ phase: "finished", canResume: true, unfinished: 1 })).toEqual({ title: "Retry 1 unfinished?", confirm: "Retry" });
    expect(resumeDialogLabels({ phase: "paused", canResume: true, unfinished: 7 })).toEqual({ title: "Resume this run?", confirm: "Resume" });
  });
  it("resumeButtonLabel", () => {
    expect(resumeButtonLabel({ phase: "paused", canResume: true, unfinished: 7 })).toBe("Resume (7 left)");
    expect(resumeButtonLabel({ phase: "finished", canResume: true, unfinished: 3 })).toBe("Retry 3 unfinished");
  });
  it("pendingPriorNote", () => {
    expect(pendingPriorNote({ lastPriorInterrupted: true, lastPriorFailureClass: "interrupted" })).toBe(
      "Stopped earlier. Continues from its finished holes."
    );
    expect(pendingPriorNote({ lastPriorInterrupted: false, lastPriorFailureClass: "timeout" })).toBe("Last failure: timeout");
    expect(pendingPriorNote({ lastPriorInterrupted: false, lastPriorFailureClass: null })).toBe("No failure class recorded");
  });
  it("courseProgressText counts holes done or kept of expected", () => {
    const card = { name: "Pines", key: "abcdef123456", holes: { expected: 18, done: [1, 2], kept: [2, 3] } };
    expect(courseProgressText(card)).toBe("Pines: 3 of 18 holes");
    expect(courseProgressText({ ...card, name: null, holes: { expected: null, done: [], kept: [] } })).toBe("abcdef12: 0 holes");
  });
});

describe("pollMs with control", () => {
  const b = (live: boolean, phase: string) => ({ run: { live }, current: [], control: { phase } }) as never;
  it("is fast while stopping", () => {
    expect(pollMs(b(false, "stopping"))).toBe(2000);
  });
  it("is fast until the fast window ends, then slow", () => {
    expect(pollMs(b(false, "paused"), 5000, 4000)).toBe(2000);
    expect(pollMs(b(false, "paused"), 5000, 5000)).toBe(10000);
    expect(pollMs(null, 5000, 4000)).toBe(2000);
    expect(RESUME_FAST_MS).toBe(30000);
  });
});

describe("controlFailure", () => {
  it("reads the error and detail", () => {
    expect(controlFailure(409, { error: "Not now.", detail: "tail" })).toEqual({ error: "Not now.", detail: "tail" });
    expect(controlFailure(409, { error: "Not now.", detail: null })).toEqual({ error: "Not now.", detail: null });
  });
  it("falls back to the status for a body without an error sentence", () => {
    expect(controlFailure(500, null)).toEqual({ error: "HTTP 500", detail: null });
    expect(controlFailure(500, { error: 5 })).toEqual({ error: "HTTP 500", detail: null });
  });
});

describe("review fixes", () => {
  it("pendingChip: amber continues for an interrupted item, red failed-before otherwise", () => {
    const a = pendingChip({ priorAttempts: 2, lastPriorInterrupted: true, lastPriorFailureClass: "interrupted" });
    expect(a).toEqual({ text: "continues", tone: "amber", title: "Stopped earlier. Continues from its finished holes." });
    const r = pendingChip({ priorAttempts: 2, lastPriorInterrupted: false, lastPriorFailureClass: "timeout" });
    expect(r).toEqual({ text: "failed before ×2", tone: "red", title: "Last failure: timeout" });
    expect(pendingChip({ priorAttempts: 0, lastPriorInterrupted: false, lastPriorFailureClass: null })).toBeNull();
  });
  it("attemptStatusView: interrupted rows never read failed", () => {
    expect(attemptStatusView({ status: "failed", interrupted: true })).toEqual({ text: "cut off by a stop", muted: true });
    expect(attemptStatusView({ status: "failed", interrupted: false })).toEqual({ text: "failed", muted: false });
  });
  it("resumeLocked: locked in the window until the phase is running", () => {
    expect(resumeLocked(true, "paused")).toBe(true);
    expect(resumeLocked(true, "running")).toBe(false);
    expect(resumeLocked(false, "paused")).toBe(false);
  });
  it("effectiveFilter falls back to all when the interrupted count is 0", () => {
    const c = { all: 3, ok: 3, failed: 0, interrupted: 0, skipped: 0, other: 0 };
    expect(effectiveFilter("interrupted", c)).toBe("all");
    expect(effectiveFilter("interrupted", { ...c, interrupted: 1 })).toBe("interrupted");
    expect(effectiveFilter("ok", c)).toBe("ok");
  });
  it("fastUntilFor only applies to the run it was set for", () => {
    expect(fastUntilFor({ run: "a", until: 9 }, "a")).toBe(9);
    expect(fastUntilFor({ run: "a", until: 9 }, "b")).toBe(0);
    expect(fastUntilFor(null, "a")).toBe(0);
  });
});

describe("startBlockLine", () => {
  const S = "The drive is not attached. Attach it, then start again.";
  it("a root blocker shows its sentence", () => {
    expect(startBlockLine({ startBlocked: S, startRootBlocked: true }, null)).toBe(S);
  });
  it("another blocker shows nothing", () => {
    expect(startBlockLine({ startBlocked: "This run is already running.", startRootBlocked: undefined }, null)).toBeNull();
  });
  it("no blocker shows nothing", () => {
    expect(startBlockLine({ startBlocked: null, startRootBlocked: undefined }, null)).toBeNull();
  });
  it("the same sentence already shown as the note is not repeated", () => {
    expect(startBlockLine({ startBlocked: S, startRootBlocked: true }, S)).toBeNull();
  });
  it("a different note does not hide it", () => {
    expect(startBlockLine({ startBlocked: S, startRootBlocked: true }, "Other.")).toBe(S);
  });
});

describe("resumeOffer", () => {
  it("wait set: no button, the sentence shows (even if a stale board says canResume)", () => {
    expect(resumeOffer({ canResume: true, resumeWait: "A course is still running." })).toEqual({ show: false, wait: "A course is still running." });
  });
  it("wait null: the button follows canResume", () => {
    expect(resumeOffer({ canResume: true, resumeWait: null })).toEqual({ show: true, wait: null });
    expect(resumeOffer({ canResume: false, resumeWait: null })).toEqual({ show: false, wait: null });
  });
});

describe("pause helpers", () => {
  it("pausingText counts running courses", () => {
    expect(pausingText(0)).toBe("Finishing up.");
    expect(pausingText(1)).toBe("1 course still running. No new course starts.");
    expect(pausingText(3)).toBe("3 courses still running. No new course starts.");
  });
  const ctl = (o: object) => ({ phase: "running", canPause: false, canStop: false, resumable: true, ...o }) as never;
  it("controlButtons: pause before stop, no pause while pausing", () => {
    expect(controlButtons(ctl({ canPause: true, canStop: true }))).toEqual({ pause: true, stop: true, pauseAsksFirst: false });
    expect(controlButtons(ctl({ canPause: true, canStop: true, resumable: false }))).toEqual({ pause: true, stop: true, pauseAsksFirst: true });
    expect(controlButtons(ctl({ phase: "pausing", canPause: true, canStop: true }))).toEqual({ pause: false, stop: true, pauseAsksFirst: false });
    expect(controlButtons(ctl({ canStop: true }))).toEqual({ pause: false, stop: true, pauseAsksFirst: false });
    expect(controlButtons(ctl({ phase: "paused" }))).toEqual({ pause: false, stop: false, pauseAsksFirst: false });
  });
  it("pollMs is fast while pausing", () => {
    expect(pollMs({ run: { live: false }, current: [], control: { phase: "pausing" } } as never)).toBe(2000);
  });
});

describe("resumeRequest", () => {
  it("is null while the upload fact is unknown, so Resume cannot fire", () => {
    expect(resumeRequest("grp/a", undefined)).toBeNull();
  });
  it("carries exactly the upload choice the page showed", () => {
    expect(resumeRequest("grp/a", { on: false, removeLocal: false })).toEqual({ run: "grp/a", action: "resume", upload: { on: false, removeLocal: false } });
    expect(resumeRequest("grp/a", { on: true, removeLocal: true })).toEqual({ run: "grp/a", action: "resume", upload: { on: true, removeLocal: true } });
  });
});
