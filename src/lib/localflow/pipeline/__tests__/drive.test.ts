import { describe, it, expect } from "vitest";
import {
  childEnv, controlState, driveState, DRIVE_NOT_ATTACHED, DRIVE_UNAVAILABLE_NOTE, NO_DRIVE_ROOT, parseLaunchArgv, rerunToken, resumeBlocker, startBlocker, startToken,
  UPLOAD_OR_DRIVE, uploadOf, uploadShownMatches, type ControlFacts, type ControlStateInput,
} from "../control";
import { consoleHidden, planEnv } from "../controlServer";
import { composeLaunch, newRunToken } from "../newRun";
import { planLines, newRunUploadLines, resumeConfirmLines, DRIVE_LABEL, DRIVE_NOTE, DRIVE_HINT, chooseDest } from "../newRunText";
import { archiveTotals, deriveArchive, parseReceipt } from "../archive";
import { archiveChips, driveReasonText, removedPanelText, runUploadSentence, totalsLine, uploadNotes } from "../archiveText";
import { parsePush } from "../ledgerArchive";
import { parsePlanLine, toPlanResponse } from "../plan";
import { uploadLines } from "../planText";
import { driverRefusalText, rerunUploadLine } from "../rerunText";
import { parseRunFile, type LaunchRecord, type RunFile } from "../runfile";
import type { LedgerRow } from "../ledger";
import { K1, runFileJson } from "./helpers";

const SCRIPT = "/PB/Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py";
const HEAD = ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "/PB/db", "--stages", "seed"];
const MARK = "/Volumes/MARKDRIVE-77/deep";
const LAUNCH = { python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train", argv: [...HEAD, "--", "--read-stats"], env: { CD_UPLOAD: "none", PATH: "/usr/bin" } as Record<string, string>, secretEnv: [] as string[] };
const mkRun = (extra: string[]): RunFile =>
  parseRunFile(runFileJson({ control: { version: 1 }, launch: { ...LAUNCH, argv: [...HEAD, ...extra, "--", "--read-stats"] }, worklist: { path: "/PB/wl.csv", sha256: "abc" } })) as RunFile;
const facts = (env: Record<string, string | undefined>, isDir?: (p: string) => boolean): ControlFacts => ({
  runDir: "/real/run", allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: env,
  exists: () => true, realpath: (p) => p, worklistSha256: () => "abc", secretAvailable: () => true, ...(isDir === undefined ? {} : { driveDirExists: isDir }),
});
const T = (f: string): string => `This run uploads with settings given in the terminal (${f}). Resume it from the terminal.`;
const parse = (...extra: string[]) => {
  const p = parseLaunchArgv([...HEAD, ...extra, "--", "--read-stats"]);
  if (typeof p === "string") throw new Error(p);
  return p.upload;
};
const launchOf = (...extra: string[]): LaunchRecord => ({ ...(LAUNCH as unknown as LaunchRecord), argv: [...HEAD, ...extra, "--", "--read-stats"] });

describe("recorded --drive-root", () => {
  it("a bare --drive-root is a drive run (upload counts as on, so the shared rules treat it like an upload)", () => {
    expect(parse("--drive-root", "--delete-local-after-push")).toEqual({ on: true, removeLocal: true, drive: true });
    expect(parse("--drive-root")).toEqual({ on: true, removeLocal: false, drive: true });
    expect(parseLaunchArgv([...HEAD, "--drive-root"])).toMatchObject({ upload: { drive: true } });
    expect(uploadOf(launchOf("--drive-root", "--delete-local-after-push"))).toEqual({ on: true, removeLocal: true, drive: true });
  });
  it("an upload run has no drive field", () => {
    expect(parse("--push-root")).toEqual({ on: true, removeLocal: false });
    expect(uploadOf(launchOf())).toEqual({ on: false, removeLocal: false });
  });
  it.each([
    ["a value", ["--drive-root", "/Volumes/x"], "--drive-root"],
    ["<redacted>", ["--drive-root", "<redacted>"], "--drive-root"],
    ["=value", ["--drive-root=/Volumes/x"], "--drive-root"],
    ["an abbreviation", ["--drive-ro"], "--drive-ro"],
  ])("a terminal setting: %s", (_n, extra, flag) => {
    expect(parseLaunchArgv([...HEAD, ...extra, "--", "--read-stats"])).toBe(T(flag));
  });
  it("both roots together are refused with the plain sentence", () => {
    expect(parseLaunchArgv([...HEAD, "--push-root", "--drive-root"])).toBe(UPLOAD_OR_DRIVE);
    expect(UPLOAD_OR_DRIVE).toBe("Choose the upload or the drive, not both.");
  });
  it("removing local files needs an upload or a drive", () => {
    expect(parseLaunchArgv([...HEAD, "--delete-local-after-push"])).toBe("This start removes local files without an upload.");
    expect(parseLaunchArgv([...HEAD, "--drive-root", "--delete-local-after-push"])).not.toBeTypeOf("string");
  });
  it("a flag given twice is refused", () => {
    expect(parseLaunchArgv([...HEAD, "--drive-root", "--drive-root"])).toContain("given twice");
  });
  it("uploadShownMatches compares the drive choice too", () => {
    const d = { on: true, removeLocal: true, drive: true };
    expect(uploadShownMatches(d, d)).toBe(true);
    expect(uploadShownMatches({ on: true, removeLocal: true }, d)).toBe(false);
    expect(uploadShownMatches(d, { on: true, removeLocal: true })).toBe(false);
    expect(uploadShownMatches({ on: true, removeLocal: true, drive: false }, { on: true, removeLocal: true })).toBe(true);
  });
});

describe("the drive state and blockers", () => {
  const isDir = (p: string): boolean => p === MARK;
  it("unset and empty values are unset; a relative one is invalid; a missing folder is missing; an existing folder is ready", () => {
    expect(driveState({}, isDir)).toBe("unset");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "" }, isDir)).toBe("unset");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "Volumes/x" }, isDir)).toBe("invalid");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: "/Volumes/other" }, isDir)).toBe("missing");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: MARK }, isDir)).toBe("ready");
    expect(driveState({ PLAYBOOK_DRIVE_ROOT: MARK })).toBe("missing");
  });
  it("a drive run starts and resumes only when the drive is ready", () => {
    const run = mkRun(["--drive-root", "--delete-local-after-push"]);
    expect(resumeBlocker(run, facts({ PLAYBOOK_DRIVE_ROOT: MARK }, isDir))).toBeNull();
    expect(startBlocker(run, facts({ PLAYBOOK_DRIVE_ROOT: MARK }, isDir))).toBeNull();
    expect(resumeBlocker(run, facts({}, isDir))).toBe(NO_DRIVE_ROOT);
    expect(startBlocker(run, facts({ PLAYBOOK_DRIVE_ROOT: "/Volumes/other" }, isDir))).toBe(DRIVE_NOT_ATTACHED);
    expect(NO_DRIVE_ROOT).toBe("No drive folder is set where the console was started.");
    expect(DRIVE_NOT_ATTACHED).toBe("The drive is not attached. Attach it, then start again.");
  });
  it("a drive run does not need the upload root, and an upload run does not need the drive", () => {
    expect(resumeBlocker(mkRun(["--drive-root"]), facts({ PLAYBOOK_DRIVE_ROOT: MARK }, isDir))).toBeNull();
    expect(resumeBlocker(mkRun(["--push-root"]), facts({ PLAYBOOK_PUSH_ROOT: "s3://b/p" }, () => false))).toBeNull();
  });
});

describe("childEnv and planEnv with a drive", () => {
  const base = { PATH: "/usr/bin", PLAYBOOK_PUSH_ROOT: "s3://b/p", PLAYBOOK_DRIVE_ROOT: MARK };
  const drive = { on: true, removeLocal: true, drive: true };
  it("a drive start gets the drive folder and never the upload root; the folder name is cleared for every other child", () => {
    const e = childEnv(base, launchOf(), {}, drive);
    expect(e.PLAYBOOK_DRIVE_ROOT).toBe(MARK);
    expect(e.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(childEnv(base, launchOf(), {}, { on: true, removeLocal: false }).PLAYBOOK_DRIVE_ROOT).toBeUndefined();
    expect(childEnv(base, launchOf(), {}).PLAYBOOK_DRIVE_ROOT).toBeUndefined();
    expect(childEnv(base, launchOf(), {}, { on: false, removeLocal: false }).PLAYBOOK_DRIVE_ROOT).toBeUndefined();
  });
  it("a drive start without a drive folder in the console gets none", () => {
    expect(childEnv({ PATH: "/usr/bin" }, launchOf(), {}, drive).PLAYBOOK_DRIVE_ROOT).toBeUndefined();
  });
  it("the plan child of a drive start gets the folder", () => {
    expect(planEnv(base, launchOf(), drive).PLAYBOOK_DRIVE_ROOT).toBe(MARK);
    expect(planEnv(base, launchOf()).PLAYBOOK_DRIVE_ROOT).toBeUndefined();
  });
  it("consoleHidden hides the drive folder (whole path only)", () => {
    const h = consoleHidden({ PLAYBOOK_DRIVE_ROOT: MARK });
    expect(h).toContain(MARK);
    expect(h).not.toContain("MARKDRIVE-77");
  });
});

describe("tokens", () => {
  it("startToken and rerunToken change with the drive choice", () => {
    const a = { on: true, removeLocal: true };
    const b = { on: true, removeLocal: true, drive: true };
    expect(startToken("s", "t", a)).not.toBe(startToken("s", "t", b));
    expect(rerunToken("s", "t", [K1], "qc", a)).not.toBe(rerunToken("s", "t", [K1], "qc", b));
    expect(startToken("s", "t", b)).toBe(startToken("s", "t", { ...b }));
  });
  it("newRunToken changes with the drive choice", () => {
    const l = launchOf();
    expect(newRunToken("t", "s", l, "n", 2, false, false, true)).not.toBe(newRunToken("t", "s", l, "n", 2, false, false, false));
    expect(newRunToken("t", "s", l, "n", 2, false, false)).toBe(newRunToken("t", "s", l, "n", 2, false, false, false));
  });
});

describe("composeLaunch with a drive", () => {
  const to = { outRoot: "/o", worklist: "/w", workers: 2, upload: false, removeLocal: false };
  const head = (r: LaunchRecord | string): string[] => (typeof r === "string" ? [r] : r.argv.slice(0, r.argv.indexOf("--")));
  it("appends the bare --drive-root and --delete-local-after-push", () => {
    const out = head(composeLaunch(launchOf(), { ...to, drive: true }));
    expect(out.slice(-2)).toEqual(["--drive-root", "--delete-local-after-push"]);
    expect(out).not.toContain("--push-root");
  });
  it("drops a template's drive flag (and its upload flags) and never writes both roots", () => {
    const a = head(composeLaunch(launchOf("--drive-root", "--delete-local-after-push"), to));
    expect(a).not.toContain("--drive-root");
    expect(a).not.toContain("--delete-local-after-push");
    const b = head(composeLaunch(launchOf("--push-root"), { ...to, drive: true }));
    expect(b.filter((t) => t === "--push-root" || t === "--drive-root")).toEqual(["--drive-root"]);
  });
  it("drive together with upload or removeLocal is refused", () => {
    expect(composeLaunch(launchOf(), { ...to, upload: true, drive: true })).toBe(UPLOAD_OR_DRIVE);
    expect(composeLaunch(launchOf(), { ...to, removeLocal: true, drive: true })).toBe(UPLOAD_OR_DRIVE);
  });
  it("without the drive the result is as before", () => {
    expect(head(composeLaunch(launchOf(), { ...to, upload: true, removeLocal: true })).slice(-2)).toEqual(["--push-root", "--delete-local-after-push"]);
  });
});

describe("new run text", () => {
  const plan = { ok: true as const, run: "n", steps: ["seed"], workers: 2, timeoutMin: null, pictureYear: null, notCopied: [], freeGiB: null, retry: false, token: "t" };
  it("the check says move to the drive", () => {
    const lines = planLines({ ...plan, upload: { on: true, removeLocal: true, drive: true } });
    expect(lines.join("\n")).toContain("drive");
    expect(newRunUploadLines({ on: true, removeLocal: true, drive: true })[0]).not.toBe(newRunUploadLines({ on: true, removeLocal: true })[0]);
    expect(newRunUploadLines({ on: true, removeLocal: false })).toEqual(["Upload: on."]);
  });
  it("fixed texts", () => {
    expect(DRIVE_LABEL).toBe("Move each finished course to the attached drive");
    expect(DRIVE_NOTE).toBe("Each course is copied to the drive, checked, then removed from this Mac. Opening a moved course on this page is not built yet.");
    expect(DRIVE_HINT.unset).toBe("No drive folder is set where the console was started.");
    expect(DRIVE_HINT.missing).toBe("The drive is not attached.");
  });
  it("ticking the drive clears the upload boxes; ticking the upload clears the drive", () => {
    const up = { upload: true, removeLocal: true, drive: false };
    expect(chooseDest(up, "drive", true)).toEqual({ upload: false, removeLocal: false, drive: true });
    const dr = { upload: false, removeLocal: false, drive: true };
    expect(chooseDest(dr, "upload", true)).toEqual({ upload: true, removeLocal: false, drive: false });
    expect(chooseDest(up, "upload", false)).toEqual({ upload: false, removeLocal: false, drive: false });
    expect(chooseDest(up, "removeLocal", false)).toEqual({ upload: true, removeLocal: false, drive: false });
    expect(chooseDest(dr, "drive", false)).toEqual({ upload: false, removeLocal: false, drive: false });
  });
  it("the resume confirm of a drive run says drive and not upload", () => {
    const lines = resumeConfirmLines({ on: true, removeLocal: true, drive: true });
    expect(lines.join(" ")).toMatch(/drive/);
    expect(lines.join(" ")).not.toMatch(/uploads each/);
    expect(runUploadSentence({ on: true, removeLocal: true })).toBe("This run uploads each finished course and then removes its local files.");
    expect(runUploadSentence({ on: true, removeLocal: true, drive: true })).toMatch(/drive/);
  });
  it("the run again line and plan lines name the drive", () => {
    expect(rerunUploadLine({ on: true, removeLocal: true, drive: true, doneNotUploaded: 0 })).toMatch(/drive/);
    expect(rerunUploadLine({ on: true, removeLocal: false, doneNotUploaded: 0 })).toBe("This run uploads: the course is uploaded again when it finishes.");
    expect(uploadLines({ on: true, removeLocal: true, drive: true, doneNotUploaded: 2, uploadOnly: 1 }).join(" ")).toMatch(/drive/);
    expect(uploadLines({ on: true, removeLocal: true, doneNotUploaded: 0 })).toEqual(["Upload: on. Local files are removed after a checked upload."]);
  });
});

const pushRow = (attempt: number, push: Record<string, unknown>): LedgerRow => ({
  key: K1, attempt, started: null, ended: null, seconds: null, status: "ok", failureClass: null,
  push: parsePush({ result: "ok", ...push }) ?? undefined,
});

describe("push and receipt with where drive", () => {
  it("parsePush keeps where and driveReason; anything else is dropped; the push is not dropped", () => {
    expect(parsePush({ result: "ok", where: "drive" })).toMatchObject({ result: "ok", where: "drive" });
    expect(parsePush({ result: "upload-failed", where: "drive", driveReason: "not-attached" })).toMatchObject({ where: "drive", driveReason: "not-attached" });
    for (const r of ["not-attached", "same-disk", "read-only", "full"]) expect(parsePush({ result: "upload-failed", where: "drive", driveReason: r })).toMatchObject({ driveReason: r });
    const odd = parsePush({ result: "upload-failed", where: "archive", driveReason: "weird" });
    expect(odd).not.toBeNull();
    expect(odd?.where).toBeUndefined();
    expect(odd?.driveReason).toBeUndefined();
    expect(parsePush({ result: "ok" })?.where).toBeUndefined();
    expect(parsePush({ result: "ok", where: 5, driveReason: 7 })?.where).toBeUndefined();
  });
  it("parseReceipt keeps where drive only", () => {
    expect(parseReceipt({ attempt: 1, where: "drive" }, K1)).toMatchObject({ where: "drive" });
    expect(parseReceipt({ attempt: 1, where: "elsewhere" }, K1)?.where).toBeUndefined();
    expect(parseReceipt({ attempt: 1 }, K1)).toEqual({ attempt: 1, pushedAt: null, storageClass: null, files: null, bytes: null });
  });
  it("deriveArchive says where: archive by default, drive for a drive row or receipt", () => {
    expect(deriveArchive([pushRow(1, {})], { attempt: 1, pushedAt: null, storageClass: null, files: 1, bytes: 1 }, true).where).toBe("archive");
    expect(deriveArchive([pushRow(1, { where: "drive" })], { attempt: 1, pushedAt: null, storageClass: null, files: 1, bytes: 1, where: "drive" }, false)).toMatchObject({ where: "drive", upload: "uploaded", local: "removed" });
    expect(deriveArchive([], { attempt: 1, pushedAt: null, storageClass: null, files: 1, bytes: 1, where: "drive" }, true).where).toBe("drive");
  });
  it("a failed move carries the reason, only while it is the newest push", () => {
    const failed = pushRow(1, { result: "upload-failed", where: "drive", driveReason: "full" });
    expect(deriveArchive([failed], null, true)).toMatchObject({ upload: "failed", where: "drive", driveReason: "full" });
    expect(deriveArchive([failed, pushRow(2, { where: "drive" })], null, true).driveReason).toBeUndefined();
    expect(deriveArchive([pushRow(1, { result: "upload-failed" })], null, true).driveReason).toBeUndefined();
  });
  it("totals carry where only for a drive run", () => {
    const item = (where: "archive" | "drive") => ({ archive: { ...deriveArchive([pushRow(1, where === "drive" ? { where } : {})], null, true), where }, folderExists: true });
    expect(archiveTotals([item("drive")]).where).toBe("drive");
    expect(archiveTotals([item("archive")]).where).toBeUndefined();
  });
});

describe("drive texts", () => {
  it("reason sentences", () => {
    expect(driveReasonText("not-attached")).toBe("The drive was not attached.");
    expect(driveReasonText("same-disk")).toBe("The drive folder is on this Mac's own disk.");
    expect(driveReasonText("read-only")).toBe("The drive is read-only.");
    expect(driveReasonText("full")).toBe("The drive is full.");
    expect(uploadNotes({ driveReason: "full" })).toContain("The drive is full.");
    expect(uploadNotes({})).toEqual([]);
  });
  it("totals line and removed panel", () => {
    const t = { courses: 3, uploaded: 2, removed: 2, bytesUploaded: 2048, bytesOnMac: 0, failed: 1 };
    expect(totalsLine(t)).toBe("Uploaded 2 · local files removed 2 · 2.0 KiB uploaded · 0 B still on this Mac · 1 upload failed");
    expect(totalsLine({ ...t, where: "drive" })).toBe("Moved to the drive 2 · local files removed 2 · 2.0 KiB on the drive · 0 B still on this Mac · 1 move failed");
    expect(removedPanelText(null)).toContain("This course was uploaded.");
    expect(removedPanelText(null, "drive")).toContain("This course was moved to the drive.");
    expect(removedPanelText(null, "drive")).toContain("Opening a moved course on this page is not built yet.");
  });
  it("chips say moved to the drive", () => {
    const a = { upload: "uploaded" as const, local: "removed" as const, keptForReview: false, removalIncomplete: false };
    expect(archiveChips(a)[0].text).toBe("Uploaded · local files removed");
    expect(archiveChips({ ...a, where: "drive" })[0].text).toBe("Moved to the drive · local files removed");
    expect(archiveChips({ ...a, upload: "failed", where: "drive" })[0].text).toBe("Move failed");
    expect(archiveChips({ ...a, upload: "failed" })[0].text).toBe("Upload failed");
  });
});

describe("a run that stopped because the drive was not available", () => {
  const input = (over: Partial<ControlStateInput> = {}): ControlStateInput => ({
    hasRunFile: true, alive: false, controlVersion: 2, stopRequested: false, pauseRequested: false, endedReason: "drive-unavailable", endedAt: "x", blocker: null, unfinished: 2, earlierAlive: false, ...over,
  });
  it("shows the fixed sentence; other reasons show nothing", () => {
    expect(controlState(input()).endNote).toBe(DRIVE_UNAVAILABLE_NOTE);
    expect(DRIVE_UNAVAILABLE_NOTE).toBe("Stopped: the drive was not available. Attach it, then resume.");
    expect(controlState(input({ endedReason: "paused" })).endNote).toBeUndefined();
    expect(controlState(input({ endedReason: "something new" })).endNote).toBeUndefined();
    expect(controlState(input({ alive: true })).endNote).toBeUndefined();
  });
});

describe("the driver's plan and start refusals", () => {
  const line = { plan: 1, worklistSha256: "a".repeat(64), rows: 1, inScope: 1, done: 0, skipped: 0, beyondLimit: 0, toRun: [], upload: { doneNotUploaded: 0, where: "drive" } };
  it("the plan line says where; an unknown value is ignored", () => {
    const p = parsePlanLine(JSON.stringify(line));
    expect(p).not.toBeNull();
    const answer = toPlanResponse("r", "s", p!, [], new Set(), { on: true, removeLocal: true });
    expect(answer.upload).toMatchObject({ on: true, drive: true });
    const other = parsePlanLine(JSON.stringify({ ...line, upload: { doneNotUploaded: 0, where: "s3" } }));
    expect(toPlanResponse("r", "s", other!, [], new Set(), { on: true, removeLocal: true }).upload?.drive).toBeUndefined();
    expect(toPlanResponse("r", "s", other!, [], new Set(), { on: true, removeLocal: true, drive: true }).upload?.drive).toBe(true);
  });
  it.each([
    ["batch refused to start: the drive is not attached.", "The drive is not attached. Attach it, then start again."],
    ["batch refused to start: the drive folder is on the same disk as the run.", "The drive folder is on this Mac's own disk. Choose a folder on the attached drive."],
    ["batch refused to start: the drive is read-only.", "The drive is read-only."],
    ["batch refused to start: the drive is full.", "The drive is full."],
  ])("%s", (text, sentence) => {
    expect(driverRefusalText(`${text}\n`, false)).toBe(sentence);
  });
});
