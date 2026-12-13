// Upload-only attempts (driver change): new ledger/plan fields, the upload notes, the stage strip of a running upload-only attempt,
// "Run again" for an upload failure, and the resume/plan sentences.

import { describe, it, expect } from "vitest";
import { parseLedger } from "../ledger";
import { parsePush } from "../ledgerArchive";
import { parsePlanLine, toPlanResponse } from "../plan";
import { archiveTotals, deriveArchive } from "../archive";
import { archiveChips, existsDifferentText, uploadNotes } from "../archiveText";
import { buildBoard, isPushFailed } from "../lanes";
import { stageCells } from "../stages";
import { buildCourseDetail, type CourseFacts } from "../coursedetail";
import { parseMarker, parseRunFile } from "../runfile";
import { earlierProcessAlive } from "../controlFacts";
import { attemptRows } from "../coursedetail";
import { formatDuration } from "../format";
import { parseTiming } from "../stages";
import { resumeConfirmLines } from "../newRunText";
import { uploadLines } from "../planText";
import type { LedgerRow } from "../ledger";
import { K1, K2, T0, T1, T2, ledgerRow, marker as markerJson, runFileJson, timingJson } from "./helpers";

const SHA = "a".repeat(64);
const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({ key: K1, attempt: 1, started: T1, ended: T2, seconds: 600, status: "ok", failureClass: null, ...over });
const failedPush = (over: Partial<LedgerRow> = {}): LedgerRow => row({ status: "failed", failureClass: "push-failed", ...over });
const run = (over: Record<string, unknown> = {}) => parseRunFile(runFileJson({ toRun: [K1, K2], ...over }));

describe("A: ledger and push parsing", () => {
  const one = (o: Record<string, unknown>) => parseLedger(JSON.stringify(ledgerRow(K1, o))).rows[0];
  it("uploadOnly is kept only as the boolean true", () => {
    expect(one({ uploadOnly: true }).uploadOnly).toBe(true);
    for (const bad of [false, "true", 1, null, {}]) expect(Object.keys(one({ uploadOnly: bad }))).not.toContain("uploadOnly");
    expect(Object.keys(one({}))).not.toContain("uploadOnly");
  });
  it("push.alreadyThere is a whole number of 0 or more, else absent", () => {
    const p = (v: unknown) => parsePush({ result: "ok", alreadyThere: v });
    expect(p(7)?.alreadyThere).toBe(7);
    expect(p(0)?.alreadyThere).toBe(0);
    for (const bad of [-1, 1.5, "3", null, Number.NaN, 2 ** 60]) expect(Object.keys(p(bad) ?? {})).not.toContain("alreadyThere");
    expect(Object.keys(parsePush({ result: "ok" }) ?? {})).not.toContain("alreadyThere");
  });
  it("plan upload.uploadOnly is a whole number, read on its own, else absent", () => {
    const base = { plan: 1, worklistSha256: SHA, rows: 1, inScope: 1, done: 0, skipped: 0, beyondLimit: 0, toRun: [] };
    const parse = (upload: unknown) => parsePlanLine(JSON.stringify({ ...base, upload }) + "\n");
    expect(parse({ doneNotUploaded: 2, uploadOnly: 3 })?.uploadOnly).toBe(3);
    expect(parse({ uploadOnly: 3 })?.uploadOnly).toBe(3);
    expect(parse({ uploadOnly: 3 })?.doneNotUploaded).toBeUndefined();
    for (const bad of [-1, "3", 1.5, null]) expect(Object.keys(parse({ doneNotUploaded: 1, uploadOnly: bad }) ?? {})).not.toContain("uploadOnly");
    expect(Object.keys(parse(5) ?? {})).not.toContain("uploadOnly");
    expect(Object.keys(parse(undefined) ?? {})).not.toContain("uploadOnly");
  });
  it("the plan answer carries uploadOnly inside upload only when the driver gave it", () => {
    const line = parsePlanLine(JSON.stringify({ plan: 1, worklistSha256: SHA, rows: 1, inScope: 1, done: 0, skipped: 0, beyondLimit: 0, toRun: [], upload: { doneNotUploaded: 1, uploadOnly: 2 } }) + "\n");
    const res = toPlanResponse("r", T1, line!, [], new Set(), { on: true, removeLocal: false });
    expect(res.upload).toEqual({ on: true, removeLocal: false, doneNotUploaded: 1, uploadOnly: 2 });
    const none = toPlanResponse("r", T1, { ...line!, uploadOnly: undefined }, [], new Set(), { on: true, removeLocal: false });
    expect(none.upload).toEqual({ on: true, removeLocal: false, doneNotUploaded: 1 });
  });
});

describe("B: archive facts and upload notes", () => {
  it("the course response carries alreadyThere and uploadOnly (through buildCourseDetail, not only deriveArchive)", () => {
    const rows = [row({ attempt: 1, status: "failed", failureClass: "push-failed" }), row({ attempt: 2, uploadOnly: true, push: { result: "ok", files: 5, bytes: 50, storageClass: null, seconds: 1, keptForReview: false, removeLocal: false, alreadyThere: 3 } })];
    const d = buildCourseDetail({
      runId: "grp/a", live: false, run: run(), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows, timing: null, holeFiles: [], qc: null, hasLog: false,
      merge: null, final: null, now: Date.parse(T2), redact: (t) => t, resumable: true, archive: deriveArchive(rows, null, true),
    });
    expect(d.archive?.alreadyThere).toBe(3);
    expect(d.archive?.uploadOnly).toBe(true);
    const plain = buildCourseDetail({ ...{ runId: "g", live: false, run: run(), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows: [row()], timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2), redact: (t: string) => t, resumable: true }, archive: deriveArchive([row()], null, true) });
    expect(Object.keys(plain.archive ?? {})).not.toContain("alreadyThere");
    expect(Object.keys(plain.archive ?? {})).not.toContain("uploadOnly");
  });
  it("a folder fingerprint on the push object is never kept", () => {
    const p = parsePush({ result: "ok", folderSha256: "ab".repeat(32), alreadyThere: 1 });
    expect(JSON.stringify(p)).not.toContain("folderSha256");
    expect(JSON.stringify(p)).not.toContain("abab");
  });
  const okPush = (over: Record<string, unknown> = {}) => ({ result: "ok" as const, files: 5, bytes: 50, storageClass: null, seconds: 1, keptForReview: false, removeLocal: false, ...over });
  it("deriveArchive takes alreadyThere from the newest row with a push and uploadOnly from the newest row", () => {
    const rows = [row({ attempt: 1, push: okPush({ alreadyThere: 2 }) }), row({ attempt: 2, uploadOnly: true, push: okPush({ alreadyThere: 5 }) })];
    expect(deriveArchive(rows, null, true)).toMatchObject({ alreadyThere: 5, uploadOnly: true });
    const older = [row({ attempt: 1, uploadOnly: true, push: okPush({ alreadyThere: 5 }) }), row({ attempt: 2 })];
    const a = deriveArchive(older, null, true);
    expect(a.alreadyThere).toBe(5); // the newest row that HAS a push
    expect(Object.keys(a)).not.toContain("uploadOnly"); // the newest row is not upload-only
  });
  it("deriveArchive adds neither field when the rows have neither", () => {
    const a = deriveArchive([row({ push: okPush() })], null, true);
    expect(Object.keys(a)).not.toContain("alreadyThere");
    expect(Object.keys(a)).not.toContain("uploadOnly");
  });
  it("the notes: one sentence each, only when they apply", () => {
    expect(uploadNotes(undefined)).toEqual([]);
    expect(uploadNotes({})).toEqual([]);
    expect(uploadNotes({ alreadyThere: 0 })).toEqual([]);
    expect(uploadNotes({ alreadyThere: 1 })).toEqual(["Already in the archive: 1 file. Not sent again."]);
    expect(uploadNotes({ alreadyThere: 12, uploadOnly: true })).toEqual([
      "Already in the archive: 12 files. Not sent again.",
      "This attempt only retried the upload. The steps were not run again.",
    ]);
    expect(uploadNotes({ uploadOnly: true })).toEqual(["This attempt only retried the upload. The steps were not run again."]);
  });
});

describe("average course time ignores upload-only attempts", () => {
  const facts = () => ({ name: null, state: null, stages: [], holes: { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null } });
  const board = (rows: LedgerRow[], toRun: string[]) => buildBoard({ run: run({ toRun, workers: 1 }), rows, markers: [], driverAlive: true, now: Date.parse(T2), facts });
  it("an upload-only ok row neither joins the average nor drags it to 0; its own Time taken stays as written", () => {
    const rows = [row({ key: K1, seconds: 176 }), row({ key: K2, attempt: 2, seconds: 0, uploadOnly: true })];
    const b = board(rows, [K1, K2]);
    expect(b.eta.meanOkSeconds).toBe(176);
    expect(b.completed.find((c) => c.key === K2)?.seconds).toBe(0);
  });
  it("with only upload-only rows there is no average (a course may contribute nothing)", () => {
    expect(board([row({ key: K2, attempt: 2, seconds: 0, uploadOnly: true })], [K2]).eta.meanOkSeconds).toBeNull();
  });
});

describe("folder-changed upload result", () => {
  const changed = (over: Partial<LedgerRow> = {}) => failedPush({ push: { result: "folder-changed" as never, files: null, bytes: null, storageClass: null, seconds: null, keptForReview: false, removeLocal: false }, ...over });
  it("is a known push result", () => {
    expect(parsePush({ result: "folder-changed", error: "the folder changed after the earlier attempt" })?.result).toBe("folder-changed");
  });
  it("counts as a failed upload, with the chip and the total", () => {
    const a = deriveArchive([changed()], null, true);
    expect(a.upload).toBe("failed");
    expect(archiveChips({ ...a, holes: null } as never).map((c) => c.text)).toEqual(["Upload failed"]);
    expect(archiveTotals([{ archive: a, folderExists: true }]).failed).toBe(1);
  });
  it("has its own plain note, only while it is the newest push result", () => {
    const a = deriveArchive([changed()], null, true);
    expect(a.folderChanged).toBe(true);
    expect(uploadNotes(a)).toEqual(["The course's files changed during the upload retry. The next resume runs the course again."]);
    const later = deriveArchive([changed(), row({ attempt: 2, push: { result: "ok", files: 1, bytes: 1, storageClass: null, seconds: 1, keptForReview: false, removeLocal: false } })], null, true);
    expect(Object.keys(later)).not.toContain("folderChanged");
  });
  it("gets no 'a resume retries only the upload' flag next to Run again, but is still offered", () => {
    const f = { runId: "grp/a", live: false, run: run(), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows: [changed()], timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2), redact: (t: string) => t, resumable: true, rerunStages: ["osmfill"], folderExists: true, uploadOn: true };
    expect(buildCourseDetail(f).rerun).toEqual({ stages: ["osmfill"] });
    expect(buildCourseDetail({ ...f, rows: [failedPush()] }).rerun).toEqual({ stages: ["osmfill"], uploadRetry: true });
  });
});

describe("C: a running upload-only attempt", () => {
  it("isPushFailed: failed with push-failed or push-refused only", () => {
    expect(isPushFailed("failed", "push-failed")).toBe(true);
    expect(isPushFailed("failed", "push-refused")).toBe(true);
    expect(isPushFailed("failed", "interrupted")).toBe(false);
    expect(isPushFailed("failed", null)).toBe(false);
    expect(isPushFailed("ok", "push-failed")).toBe(false);
  });
  it("parseMarker keeps uploadOnly only as the boolean true", () => {
    expect(parseMarker(markerJson(K1, { pid: null, uploadOnly: true }))?.uploadOnly).toBe(true);
    for (const bad of [false, "true", 1, null]) expect(Object.keys(parseMarker(markerJson(K1, { uploadOnly: bad })) ?? {})).not.toContain("uploadOnly");
    expect(Object.keys(parseMarker(markerJson(K1)) ?? {})).not.toContain("uploadOnly");
  });
  const input = { stageOrder: ["seed", "generate", "cutout"], optionalStages: ["cutout"], stagesArg: "seed,generate", defaultStages: ["seed"], courseRunFlags: [], timing: null, attemptStartedAt: T2 };
  it("stageCells with no stage lines for the attempt: a plain attempt shows the first step running", () => {
    expect(stageCells(input).map((c) => c.state)).toEqual(["running", "waiting", "off"]);
  });
  it("stageCells for an upload-only attempt: no step is running; asked steps are kept, the rest off", () => {
    const cells = stageCells({ ...input, uploadOnly: true });
    expect(cells.map((c) => c.state)).toEqual(["kept", "kept", "off"]);
    expect(cells.some((c) => c.state === "running" || c.state === "waiting")).toBe(false);
  });
  it("the course page of a running upload-only course shows no running step", () => {
    const timing = parseTiming(timingJson(K1, { seed: T0, generate: T0 }));
    const f = {
      runId: "grp/a", live: true, run: run({ stagesArg: "seed,generate" }), key: K1, name: "N", state: null, marker: { key: K1, attempt: 2, started: T2, pid: null, driverPid: 2, uploadOnly: true }, driverAlive: true,
      rows: [failedPush({ started: T0, ended: T1 })], timing, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2) + 5000, redact: (t: string) => t, resumable: true,
    } satisfies CourseFacts;
    const states = buildCourseDetail(f).stages.map((c) => c.state);
    expect(states).not.toContain("running");
    expect(states).toContain("kept");
    const normal = buildCourseDetail({ ...f, marker: { key: K1, attempt: 2, started: T2, pid: 5, driverPid: 2 } }).stages.map((c) => c.state);
    expect(normal).toContain("running"); // a normal retry of an upload failure runs steps: never shown as kept
    expect(normal).not.toContain("kept");
  });
  it("a finished upload-only attempt keeps its steps as kept, not waiting", () => {
    const timing = parseTiming(timingJson(K1, { seed: T0, generate: T0 }));
    const f = {
      runId: "grp/a", live: false, run: run({ stagesArg: "seed,generate" }), key: K1, name: "N", state: null, marker: null, driverAlive: false,
      rows: [failedPush({ started: T0, ended: T1 }), row({ attempt: 2, started: T2, ended: T2, uploadOnly: true })], timing, holeFiles: [], qc: null, hasLog: false, merge: null, final: null,
      now: Date.parse(T2) + 5000, redact: (t: string) => t, resumable: true,
    } satisfies CourseFacts;
    expect(buildCourseDetail(f).stages.map((c) => c.state)).toEqual(["kept", "kept", "off", "off"]);
    expect(buildCourseDetail({ ...f, rows: [failedPush({ started: T0, ended: T1 }), row({ attempt: 2, started: T2, ended: T2 })] }).stages.map((c) => c.state)).toContain("waiting");
  });
  it("pid null with a live driver is in flight: Current, not stalled, and no earlier process", () => {
    const m = parseMarker(markerJson(K1, { pid: null, driverPid: 123, uploadOnly: true, attempt: 2 }))!;
    const b = buildBoard({ run: run({ toRun: [K1] }), rows: [failedPush()], markers: [m], driverAlive: true, now: Date.parse(T2) + 1000, facts: () => ({ name: null, state: null, stages: [], holes: { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null } }) });
    expect(b.current).toHaveLength(1);
    expect(b.current[0]).toMatchObject({ key: K1, attempt: 2, stalled: false });
    expect(b.completed).toEqual([]);
    let called = 0;
    expect(earlierProcessAlive([m], { killGroup: () => { called++; } } as never)).toBe(false); // no course process group to wait for
    expect(called).toBe(0);
  });
  it("a ledger row of an upload-only attempt: no exit code, memory or stage times are read; it is labelled", () => {
    const text = JSON.stringify(ledgerRow(K1, { attempt: 2, status: "ok", uploadOnly: true, exitCode: null, peakMemMB: null, stageSeconds: {}, seconds: null }));
    const r = parseLedger(text).rows[0];
    expect(r.uploadOnly).toBe(true);
    for (const k of ["exitCode", "peakMemMB", "stageSeconds"]) expect(Object.keys(r)).not.toContain(k);
    const a = attemptRows([r], { startedAt: T1, redact: (t) => t })[0];
    expect(a.uploadOnly).toBe(true);
    expect(JSON.stringify(a)).not.toMatch(/NaN|exit/);
    expect(formatDuration(a.seconds)).toBe("–");
    expect(Object.keys(attemptRows([row()], { startedAt: T1, redact: (t) => t })[0])).not.toContain("uploadOnly");
  });
});

describe("D: Run again for an upload failure", () => {
  const base = (over: Partial<CourseFacts> = {}): CourseFacts => ({
    runId: "grp/a", live: false, run: run(), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows: [], timing: null, holeFiles: [], qc: null, hasLog: false,
    merge: null, final: null, now: Date.parse(T2), redact: (t) => t, resumable: true, rerunStages: ["osmfill", "trees"], folderExists: true, ...over,
  });
  const rerun = (f: Partial<CourseFacts>) => buildCourseDetail(base({ uploadOn: true, ...f })).rerun;
  it("offered for a newest upload failure with the folder present, with the upload-retry flag", () => {
    expect(rerun({ rows: [failedPush()] })).toEqual({ stages: ["osmfill", "trees"], uploadRetry: true });
  });
  it("also offered when the course waits in the Pending lane (the failure is from an earlier start)", () => {
    const r = run({ toRun: [K1], startedAt: T2 });
    expect(buildCourseDetail(base({ rows: [failedPush({ started: T0, ended: T0 })], run: r })).lane).toBe("pending");
    expect(rerun({ rows: [failedPush({ started: T0, ended: T0 })], run: r })).toEqual({ stages: ["osmfill", "trees"], uploadRetry: true });
  });
  it("an upload refusal is offered Run again but gets no retry note (the driver runs it normally)", () => {
    expect(rerun({ rows: [failedPush({ failureClass: "push-refused" })] })).toEqual({ stages: ["osmfill", "trees"] });
  });
  it("the retry note needs upload on in the run", () => {
    expect(rerun({ rows: [failedPush()], uploadOn: false })).toEqual({ stages: ["osmfill", "trees"] });
    expect(rerun({ rows: [failedPush()], uploadOn: undefined })).toEqual({ stages: ["osmfill", "trees"] });
  });
  it("not offered when the folder is gone: the reason shows, in both lanes", () => {
    const gone = { stages: [], reason: "The course files are not on this Mac." };
    expect(rerun({ rows: [failedPush()], folderExists: false })).toEqual(gone);
    const r = run({ toRun: [K1], startedAt: T2 });
    expect(rerun({ rows: [failedPush({ started: T0, ended: T0 })], run: r, folderExists: false })).toEqual(gone);
  });
  it("not offered when the run does not allow a start from the page", () => {
    expect(rerun({ rows: [failedPush()], rerunStages: null })).toBeNull();
    expect(rerun({ rows: [failedPush()], rerunStages: [] })).toBeNull();
  });
  it("not offered while the course runs", () => {
    expect(rerun({ rows: [failedPush()], marker: { key: K1, attempt: 2, started: T2, pid: 1, driverPid: 2 }, driverAlive: true, live: true })).toBeNull();
  });
  it("a course that failed in a pipeline step has no upload-retry flag; it is offered as before", () => {
    expect(rerun({ rows: [row({ status: "failed", failureClass: "timeout" })] })).toEqual({ stages: ["osmfill", "trees"] });
    expect(rerun({ rows: [row({ status: "failed", failureClass: "interrupted" })] })).toBeNull();
  });
  it("unchanged: an ok course is offered, a never-run course is not", () => {
    expect(rerun({ rows: [row()] })).toEqual({ stages: ["osmfill", "trees"] });
    expect(rerun({ rows: [], folderExists: false })).toBeNull();
  });
});

describe("E: resume and plan sentences", () => {
  it("resume: one uncounted, conditional sentence, only for an upload run with a failed upload", () => {
    const on = { on: true, removeLocal: false };
    const line = "Courses whose upload failed are uploaded again. Their steps are not run again unless their files changed.";
    expect(resumeConfirmLines(on, 0)).toEqual(["This run uploads each finished course."]);
    expect(resumeConfirmLines(on)).toEqual(["This run uploads each finished course."]);
    expect(resumeConfirmLines(on, 3)).toEqual(["This run uploads each finished course.", line]);
    expect(resumeConfirmLines(on, 1)).toEqual(["This run uploads each finished course.", line]);
    expect(resumeConfirmLines({ on: false, removeLocal: false }, 3)).toEqual([]);
    expect(resumeConfirmLines(undefined, 3)).toEqual([]);
  });
  it("plan: the same sentence when uploadOnly is above zero", () => {
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 0, uploadOnly: 0 })).toEqual(["Upload: on."]);
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 0, uploadOnly: 2 })).toEqual(["Upload: on.", "2 failed uploads will be retried. Their steps are not run again."]);
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 0, uploadOnly: 1 })).toEqual(["Upload: on.", "1 failed upload will be retried. Its steps are not run again."]);
  });
});

describe("exists-different upload result", () => {
  const push = (o: Record<string, unknown> = {}) => ({ result: "exists-different", files: 36, bytes: 123, storageClass: "GLACIER_IR", folderSha256: SHA, alreadyThere: 25, different: 3, differentFiles: ["_manifest.json", "qc.json", "timing.json"], seconds: 0.4, error: "3 files are already in the archive and are not the same", ...o });
  const changedRow = (o: Record<string, unknown> = {}) => failedPush({ push: parsePush(push(o))! });
  it("is a known push result and keeps different and differentFiles, never the hash", () => {
    const p = parsePush(push())!;
    expect(p.result).toBe("exists-different");
    expect(p.different).toBe(3);
    expect(p.differentFiles).toEqual(["_manifest.json", "qc.json", "timing.json"]);
    expect(JSON.stringify(p)).not.toContain(SHA);
  });
  it("different is a whole number of 0 or more, else absent", () => {
    for (const bad of [-1, 1.5, "3", null, 2 ** 60]) expect(Object.keys(parsePush(push({ different: bad }))!)).not.toContain("different");
    expect(parsePush(push({ different: 0 }))!.different).toBe(0);
  });
  it("differentFiles drops unsafe entries and keeps at most 20", () => {
    const bad = [5, "", "a".repeat(301), "/etc/x", "a/../b", "..", "a\u0007b", "x12345678901.json", null, {}];
    expect(parsePush(push({ differentFiles: [...bad, "ok/a.json"] }))!.differentFiles).toEqual(["ok/a.json"]);
    const many = Array.from({ length: 30 }, (_, i) => `f${i}.json`);
    expect(parsePush(push({ differentFiles: many }))!.differentFiles).toEqual(many.slice(0, 20));
    expect(Object.keys(parsePush(push({ differentFiles: "x" }))!)).not.toContain("differentFiles");
    expect(parsePush(push({ differentFiles: ["a".repeat(300), "a".repeat(301)] }))!.differentFiles).toEqual(["a".repeat(300)]);
  });
  it("counts as a failed upload", () => {
    const a = deriveArchive([changedRow()], null, true);
    expect(a.upload).toBe("failed");
    expect(archiveTotals([{ archive: a, folderExists: true }]).failed).toBe(1);
    expect(a.existsDifferent).toBe(true);
    expect(a.different).toBe(3);
  });
  it("is cleared by a later push", () => {
    const later = deriveArchive([changedRow(), row({ attempt: 2, push: { result: "ok", files: 1, bytes: 1, storageClass: null, seconds: 1, keptForReview: false, removeLocal: false } })], null, true);
    expect(Object.keys(later)).not.toContain("existsDifferent");
    expect(Object.keys(later)).not.toContain("differentFiles");
  });
  const f = { runId: "grp/a", live: false, run: run(), key: K1, name: "N", state: null, marker: null, driverAlive: false, rows: [changedRow()], timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2), redact: (t: string) => t, resumable: true, rerunStages: ["osmfill"], folderExists: true, uploadOn: true };
  it("reaches the course response through buildCourseDetail, and gets no retry note beside Run again", () => {
    const d = buildCourseDetail({ ...f, archive: deriveArchive(f.rows, null, true) });
    expect(d.archive?.existsDifferent).toBe(true);
    expect(d.archive?.different).toBe(3);
    expect(d.archive?.differentFiles).toEqual(["_manifest.json", "qc.json", "timing.json"]);
    expect(JSON.stringify(d)).not.toContain(SHA);
    expect(d.rerun).toEqual({ stages: ["osmfill"] });
  });
  it("texts: plural, singular, list with more, no count", () => {
    const t = existsDifferentText(deriveArchive([changedRow()], null, true), K1)!;
    expect(t.intro).toBe("3 files are already in the archive and are not the same. Nothing was replaced.");
    expect(t.names).toEqual(["_manifest.json", "qc.json", "timing.json"]);
    expect(t.more).toBeNull();
    expect(t.instruction).toBe("Delete these files in the archive, then resume. The resume retries only the upload while the course's files and your decisions are unchanged.");
    expect(t.where).toBe(`They are in the archive folder named ${K1}.`);
    expect(existsDifferentText({ existsDifferent: true, different: 1, differentFiles: ["a.json"] }, K1)!.intro).toBe("1 file is already in the archive and is not the same. Nothing was replaced.");
    expect(existsDifferentText({ existsDifferent: true, different: 25, differentFiles: ["a", "b"] }, K1)!.more).toBe("and 23 more");
    expect(existsDifferentText({ existsDifferent: true }, K1)!.intro).toMatch(/^Some files are already/);
    expect(existsDifferentText({ existsDifferent: true }, K1)!.more).toBeNull();
    expect(existsDifferentText({}, K1)).toBeNull();
    expect(existsDifferentText(undefined, K1)).toBeNull();
  });
  it("keeps names holding the row's own key even when it has a long digit run; other long runs still drop", () => {
    const key = "11111111-2222-4333-8444-555555555555".replace("1111", "1234567890"); // 10+ digit run inside the key
    expect(/\d{10}/.test(key)).toBe(true);
    const names = [`cache/${key}.json`, `dem/${key}.tif`, "x12345678901.json", `${key}-9999999999.json`];
    expect(parsePush(push({ differentFiles: names }), key)!.differentFiles).toEqual([`cache/${key}.json`, `dem/${key}.tif`]);
    expect(parsePush(push({ differentFiles: names }))!.differentFiles).toEqual([]);
  });
  it("the box ends when a later attempt row has no push", () => {
    const later = row({ attempt: 2, status: "failed", failureClass: "stage-failed" });
    expect(deriveArchive([changedRow(), later], null, true).existsDifferent).toBeUndefined();
    expect(deriveArchive([changedRow()], null, true).existsDifferent).toBe(true);
  });
});
