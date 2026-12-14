// Held for review (driver change): an ok row whose push result is "held-for-review" sent nothing. Parsing, the release rule, the archive
// state, the resume count, the plan line and the words.

import fs from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import { archiveTotals, deriveArchive, heldReady } from "../archive";
import { archiveOf, boardArchives } from "../archiveServer";
import { REVIEW_ELSEWHERE_LINE, archiveChips, heldHeading, heldLines } from "../archiveText";
import { buildCourseDetail, type CourseFacts } from "../coursedetail";
import { unfinishedCount } from "../control";
import { buildBoard, type BoardInput, type Facts } from "../lanes";
import type { LedgerRow } from "../ledger";
import { PUSH_RESULTS, parsePush } from "../ledgerArchive";
import { parsePlanLine, toPlanResponse } from "../plan";
import { nothingText, planSummary } from "../planText";
import { parseRunFile } from "../runfile";
import type { PlanResponse, PushRecord } from "../types";
import { K1, T1, T2, makeRun, runFileJson, tempRoot } from "./helpers";

const push = (over: Partial<PushRecord> = {}): PushRecord => ({ result: "held-for-review", files: null, bytes: null, storageClass: null, seconds: null, keptForReview: false, removeLocal: false, why: "needs-review", ...over });
const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({ key: K1, attempt: 1, started: T1, ended: T2, seconds: 600, status: "ok", failureClass: null, push: push(), ...over });
const STARTED = Date.parse(T1);

describe("parsing", () => {
  it("held-for-review is a known push result and is not a failure", () => {
    expect(PUSH_RESULTS.has("held-for-review")).toBe(true);
    expect(parsePush({ result: "held-for-review", why: "needs-review" })).toMatchObject({ result: "held-for-review", why: "needs-review" });
    expect(deriveArchive([row()], null, true).upload).not.toBe("failed");
  });
  it("why keeps only the two exact values", () => {
    expect(parsePush({ result: "held-for-review", why: "no-review-result" })?.why).toBe("no-review-result");
    for (const bad of ["Needs-Review", "other", "", 3, null, {}, ["needs-review"]]) {
      expect(Object.keys(parsePush({ result: "held-for-review", why: bad }) ?? {})).not.toContain("why");
    }
    expect(Object.keys(parsePush({ result: "held-for-review" }) ?? {})).not.toContain("why");
  });
  it("an old row's keptForReview is still read", () => {
    expect(parsePush({ result: "ok", keptForReview: true })?.keptForReview).toBe(true);
  });
});

describe("heldReady (twin of review_hold in batch_us.py)", () => {
  it("no decisions file: waiting", () => expect(heldReady(T1, null)).toBe(false));
  it("file older than the attempt: waiting", () => expect(heldReady(T1, STARTED - 1000)).toBe(false));
  it("file newer than the attempt: ready", () => expect(heldReady(T1, STARTED + 1000)).toBe(true));
  it("file at exactly the start time: waiting (must be later)", () => expect(heldReady(T1, STARTED)).toBe(false));
  it("started cannot be read and a file exists: ready", () => {
    expect(heldReady("not a time", 5)).toBe(true);
    expect(heldReady(null, 5)).toBe(true);
    expect(heldReady("not a time", null)).toBe(false);
  });
});

describe("deriveArchive", () => {
  it("newest row held: state held, waiting without a file", () => {
    const a = deriveArchive([row()], null, true);
    expect(a.upload).toBe("held");
    expect(a.held).toEqual({ why: "needs-review", ready: false });
  });
  it("ready follows the file's time, for either why", () => {
    expect(deriveArchive([row()], null, true, STARTED + 5).held).toEqual({ why: "needs-review", ready: true });
    expect(deriveArchive([row({ push: push({ why: "no-review-result" }) })], null, true, STARTED + 5).held).toEqual({ why: "no-review-result", ready: true });
    expect(deriveArchive([row({ push: push({ why: "no-review-result" }) })], null, true, STARTED - 5).held).toEqual({ why: "no-review-result", ready: false });
  });
  it("a held row without a known why is still held (no why to show)", () => {
    const a = deriveArchive([row({ push: push({ why: undefined }) })], null, true);
    expect(a.upload).toBe("held");
  });
  it("a later row ends the hold", () => {
    const a = deriveArchive([row(), row({ attempt: 2, push: undefined })], null, true);
    expect(a.upload).not.toBe("held");
    expect(Object.keys(a)).not.toContain("held");
  });
  it("an earlier held row under a newer row with a push is not held", () => {
    const a = deriveArchive([row(), row({ attempt: 2, push: push({ result: "dry-run" }) })], null, true);
    expect(Object.keys(a)).not.toContain("held");
    expect(a.upload).toBe("trial");
  });
  it("an earlier ok upload (row or receipt) is noted on the held state; none: absent", () => {
    const earlier = row({ attempt: 1, push: push({ result: "ok" }) });
    const held = row({ attempt: 2 });
    expect(deriveArchive([earlier, held], null, true).held).toEqual({ why: "needs-review", ready: false, earlierUpload: true });
    expect(deriveArchive([held], { attempt: 1, pushedAt: null, storageClass: null, files: 1, bytes: 1 }, true).held?.earlierUpload).toBe(true);
    expect(Object.keys(deriveArchive([held], null, true).held ?? {})).not.toContain("earlierUpload");
    expect(Object.keys(deriveArchive([row({ push: push({ result: "dry-run" }) }), held], null, true).held ?? {})).not.toContain("earlierUpload");
  });
  it("with an earlier upload the state is held: no Uploaded or Changed text comes from it", () => {
    const a = deriveArchive([row({ attempt: 1, push: push({ result: "ok" }) }), row({ attempt: 2 })], { attempt: 1, pushedAt: null, storageClass: null, files: 1, bytes: 1 }, true);
    expect(a).toMatchObject({ upload: "held", files: null, bytes: null });
  });
  it("holds nothing back from the totals: counted as a course, not uploaded, not failed", () => {
    const a = deriveArchive([row()], null, true);
    expect(archiveTotals([{ archive: a, folderExists: true }])).toMatchObject({ courses: 1, uploaded: 0, failed: 0 });
  });
});

describe("server: the decisions file's modification time", () => {
  const setup = (withFile: "none" | "old" | "new") => {
    const root = tempRoot();
    const dir = makeRun(root, "grp/a", { run: runFileJson({ toRun: [K1] }), ledger: [{ ...row(), push: { result: "held-for-review", why: "needs-review" } } as never] });
    if (withFile !== "none") {
      const file = path.join(dir, "overrides", `${K1}.json`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "{}");
      const t = new Date(STARTED + (withFile === "new" ? 60_000 : -60_000));
      fs.utimesSync(file, t, t);
    }
    return { root, rows: [row()] };
  };
  it("archiveOf: no file waits, an older file waits, a newer file is ready", () => {
    expect(archiveOf(setup("none").root, "grp/a", K1, [row()]).held?.ready).toBe(false);
    expect(archiveOf(setup("old").root, "grp/a", K1, [row()]).held?.ready).toBe(false);
    expect(archiveOf(setup("new").root, "grp/a", K1, [row()]).held?.ready).toBe(true);
  });
  it("boardArchives gives the same answer", () => {
    const s = setup("new");
    expect(boardArchives(s.root, "grp/a", s.rows).byKey.get(K1)?.held).toEqual({ why: "needs-review", ready: true });
  });
});

describe("resume count", () => {
  const facts = (): Facts => ({ name: "N", state: null, stages: [], holes: { expected: 18, done: [], kept: [], lastHole: null, lastKeptHole: null } });
  const run = parseRunFile(runFileJson({ toRun: [K1] }));
  const input = (o: Partial<BoardInput>): BoardInput => ({ run, rows: [row()], markers: [], driverAlive: false, now: Date.parse(T2), facts, ...o });
  it("a ready held course retries on resume and is counted as unfinished", () => {
    const b = buildBoard(input({ readyHeld: new Set([K1]) }));
    expect(b.completed[0]).toMatchObject({ key: K1, status: "ok", retryOnResume: true });
    expect(unfinishedCount(b)).toBe(1);
  });
  it("a waiting held course is not counted", () => {
    const b = buildBoard(input({ readyHeld: new Set() }));
    expect(b.completed[0]).toMatchObject({ retryOnResume: false });
    expect(unfinishedCount(b)).toBe(0);
    expect(unfinishedCount(buildBoard(input({})))).toBe(0);
  });
  it("a live driver: no retry on resume", () => {
    expect(buildBoard(input({ driverAlive: true, readyHeld: new Set([K1]) })).completed[0].retryOnResume).toBe(false);
  });
});

describe("plan line", () => {
  const SHA = "a".repeat(64);
  const base = (): Record<string, unknown> => ({ plan: 1, worklistSha256: SHA, rows: 5, inScope: 4, done: 1, skipped: 1, beyondLimit: 0, toRun: [] });
  const parse = (o: Record<string, unknown>) => parsePlanLine(JSON.stringify(o) + "\n");
  it("heldForReview: a non-negative whole number, else 0", () => {
    expect(parse({ ...base(), heldForReview: 3 })?.heldForReview).toBe(3);
    for (const bad of [-1, 1.5, "2", null, {}, 2 ** 60]) expect(parse({ ...base(), heldForReview: bad })?.heldForReview).toBe(0);
    expect(parse(base())?.heldForReview).toBe(0);
  });
  it("reaches the answer only when above 0, and the summary has one line", () => {
    const p = parse({ ...base(), heldForReview: 2 })!;
    expect(toPlanResponse("r", T1, p, [], new Set()).heldForReview).toBe(2);
    expect(Object.keys(toPlanResponse("r", T1, parse(base())!, [], new Set()))).not.toContain("heldForReview");
  });
  const plan = (over: Partial<PlanResponse> = {}): PlanResponse => ({ run: "r", sha: "a".repeat(64), startedAt: T1, rows: 10, inScope: 10, done: 4, skipped: 0, beyondLimit: 0, toRun: 6, shown: [], counts: { fresh: 3, failedBefore: 2, cutOff: 1 }, ...over });
  it("summary line, singular and plural, and nothing for 0", () => {
    expect(planSummary(plan({ heldForReview: 1 }))).toContain("1 course waits for your review and is not started.");
    expect(planSummary(plan({ heldForReview: 4 }))).toContain("4 courses wait for your review and are not started.");
    expect(planSummary(plan({ heldForReview: 0 })).join(" ")).not.toContain("review");
    expect(planSummary(plan()).join(" ")).not.toContain("review");
  });
});

describe("empty plan sentence", () => {
  const empty = (over: Partial<PlanResponse> = {}): PlanResponse => ({ run: "r", sha: "a".repeat(64), startedAt: T1, rows: 10, inScope: 10, done: 4, skipped: 0, beyondLimit: 0, toRun: 0, shown: [], counts: { fresh: 0, failedBefore: 0, cutOff: 0 }, ...over });
  it("names the waiting courses only when some wait", () => {
    expect(nothingText(empty())).toBe("Nothing to run. Every course in the list is done or skipped.");
    expect(nothingText(empty({ heldForReview: 1 }))).toBe("Nothing to run. Every course in the list is done, skipped or waiting for your review.");
  });
});

describe("words", () => {
  const h = (why: "needs-review" | "no-review-result", ready: boolean) => ({ held: { why, ready } });
  const board = (held: { why: "needs-review" | "no-review-result"; ready: boolean }) => ({ upload: "held" as const, local: "present" as const, keptForReview: false, removalIncomplete: false, held });
  it("board chips", () => {
    expect(archiveChips(board(h("needs-review", false).held))).toEqual([{ text: "Upload held · waiting for your review", tone: "paused" }]);
    expect(archiveChips(board(h("needs-review", true).held))[0].text).toBe("Upload held · new decisions, resume to apply");
    expect(archiveChips(board(h("no-review-result", true).held))[0].text).toBe("Upload held · new decisions, resume to apply");
    expect(archiveChips(board(h("no-review-result", false).held))[0].text).toBe("Upload held · no review result");
  });
  it("old rows keep their chip", () => {
    expect(archiveChips({ upload: "uploaded", local: "present", keptForReview: true, removalIncomplete: false })[0].text).toBe("Uploaded · kept for review");
  });
  const END = "This attempt sent nothing to the archive.";
  it("course page lines", () => {
    expect(heldLines(h("needs-review", false))).toEqual([
      "This course needs your review. It is not uploaded until you have reviewed it.",
      "Review it, then resume the run. The resume applies your decisions and uploads the course once the review is settled.", END,
    ]);
    const ready = ["Your review decisions are newer than this attempt. Resume the run to apply them. The course is uploaded once the review is settled.", END];
    expect(heldLines(h("needs-review", true))).toEqual(ready);
    expect(heldLines(h("no-review-result", true))).toEqual(ready);
    expect(heldLines(h("no-review-result", false))).toEqual([
      "This course has no review result, so it is not uploaded. Run it again from the quality check step.", END,
    ]);
    expect(heldLines({})).toEqual([]);
    expect(heldLines(undefined)).toEqual([]);
  });
  it("an earlier upload adds one line before the last, for every case", () => {
    const LINE = "An earlier upload of this course is in the archive. It is not replaced.";
    for (const [why, ready] of [["needs-review", false], ["needs-review", true], ["no-review-result", false], ["no-review-result", true]] as const) {
      const base = heldLines({ held: { why, ready } });
      const lines = heldLines({ held: { why, ready, earlierUpload: true } });
      expect(lines).toEqual([...base.slice(0, -1), LINE, END]);
      expect(base).not.toContain(LINE);
    }
  });
  it("the review-elsewhere line", () => {
    expect(REVIEW_ELSEWHERE_LINE).toBe("The review pages are set to another run folder, so this course cannot be opened for review from here.");
  });
  it("heading is the chip text", () => {
    expect(heldHeading({ why: "needs-review", ready: false })).toBe("Upload held · waiting for your review");
  });
});

describe("course response", () => {
  const f: CourseFacts = { runId: "grp/a", live: false, run: parseRunFile(runFileJson({ toRun: [K1] })), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows: [row()], timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2), redact: (t) => t, resumable: true, rerunStages: ["qc"], folderExists: true, uploadOn: true };
  it("carries held and keeps Run again", () => {
    const d = buildCourseDetail({ ...f, archive: deriveArchive(f.rows, null, true, STARTED + 1) });
    expect(d.archive?.upload).toBe("held");
    expect(d.archive?.held).toEqual({ why: "needs-review", ready: true });
    expect(d.rerun).toEqual({ stages: ["qc"] });
  });
  it("carries the run's review link flag, false when not given", () => {
    expect(buildCourseDetail({ ...f, reviewLinkable: true }).run.reviewLinkable).toBe(true);
    expect(buildCourseDetail(f).run.reviewLinkable).toBe(false);
  });
});
