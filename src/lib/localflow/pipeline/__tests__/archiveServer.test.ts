import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { summaryNameStats } from "../summaryNames";
import { GONE_404, MISSING_REASON, REMOVED_REASON } from "../archiveText";
import { loadBoard, loadCourseDetail, loadFinal, loadHole, loadMerged, resetPipelineCaches, type ServerOpts } from "../server";
import { K1, K2, K3, T2, V1, makeRun, tempRoot, runFileJson, ledgerRow, timingJson } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const opts = (over: Partial<ServerOpts> = {}): ServerOpts => ({ hostname: "test-host", isAlive: () => false, now: () => NOW, env: {}, ...over });
const MARK = "SECRET-MARKER-REL";
let root: string;
beforeEach(() => {
  resetPipelineCaches();
  root = tempRoot();
});

const summary = (over: Record<string, unknown> = {}) => ({
  schema: 1, name: "Archive Links", holes: 18, holeFiles: 18, verdict: "ACCEPT-minor", guardSetVersion: 3, perTier: { MINOR: 2 }, perCode: { GREEN_SMALL: 2 },
  needsReview: false, openItems: 0, sources: { naipYear: 2024, lidarYear: 2021, treeSource: "lidar", demSource: "3dep-1m", cutoutYear: 2024 },
  relevance: { limitM: 50, dropped: { tree: 3 }, treesCut: 4, lines: 18 }, featureCounts: { green: 18 }, folderBytes: 1000, folderFiles: 20, ...over,
});
const pushOk = (over: Record<string, unknown> = {}) => ({ result: "ok", files: 40, bytes: 4000, storageClass: "DEEP_ARCHIVE", seconds: 3, keptForReview: false, removeLocal: true, error: `bucket ${MARK}`, ...over });
const receiptText = (key: string, over: Record<string, unknown> = {}) => JSON.stringify({
  schema: 1, courseKey: key, attempt: 1, ended: T2, pushedAt: "2026-12-10T22:00:00.000Z", storageClass: "DEEP_ARCHIVE", files: 40, bytes: 4000,
  rootSha256: "ab".repeat(32), manifestSha256: "cd".repeat(32), manifest: { files: [{ rel: `${MARK}/holes/01.json`, bytes: 5 }] }, ...over,
});
const receiptFile = (key: string): string => `state/push/${key}.json`;
const board = (id = "a") => {
  const r = loadBoard(root, id, opts());
  if (!r.ok) throw new Error(r.error);
  return r.board;
};
const detail = (key: string, id = "a") => {
  const r = loadCourseDetail(root, id, key, opts());
  if (!r.ok) throw new Error(r.error);
  return r.course;
};
/** K1: uploaded and the folder removed. K2: uploaded, folder still there. K3: finished with no upload. */
function mk(over: Parameters<typeof makeRun>[2] = {}) {
  return makeRun(root, "a", {
    run: runFileJson({ toRun: [K1, K2, K3] }),
    ledger: [
      ledgerRow(K1, { summary: summary(), push: pushOk() }),
      ledgerRow(K2, { summary: summary({ name: "Still Here", folderBytes: 700 }), push: pushOk({ removeLocal: false }) }),
      ledgerRow(K3),
    ],
    timing: { [K2]: timingJson(K2, { seed: T2 }), [K3]: timingJson(K3, { seed: T2 }) },
    holes: { [K2]: ["01.json"], [K3]: ["01.json"] },
    files: { [receiptFile(K1)]: receiptText(K1), [receiptFile(K2)]: receiptText(K2) },
    ...over,
  });
}

describe("board archive facts", () => {
  it("a removed course keeps its name and hole count from the summary; present ones keep the timing name", () => {
    mk();
    const rows = Object.fromEntries(board().courses.map((c) => [c.key, c]));
    expect(rows[K1]).toMatchObject({ name: "Archive Links", archive: { upload: "uploaded", local: "removed", keptForReview: false, removalIncomplete: false, holes: 18 } });
    expect(rows[K2]).toMatchObject({ name: "Some Golf Links", archive: { upload: "uploaded", local: "present", removalIncomplete: false } });
  });
  it("never lists the runs folder, and looks at each course folder once", () => {
    mk();
    const dirs = vi.spyOn(fs, "readdirSync");
    const stats = vi.spyOn(fs, "lstatSync");
    board();
    const folder = (k: string): string => path.join(root, "a", "runs", k);
    expect(dirs.mock.calls.map((c) => String(c[0]))).not.toContain(path.join(root, "a", "runs"));
    for (const k of [K1, K2]) expect(stats.mock.calls.filter((c) => String(c[0]) === folder(k))).toHaveLength(1);
    vi.restoreAllMocks();
  });
  it("a course with no push row and no receipt carries no archive block", () => {
    mk();
    expect(Object.keys(board().courses.find((c) => c.key === K3) ?? {})).not.toContain("archive");
  });
  it("totals: uploaded, removed, bytes uploaded, bytes still here, failed", () => {
    mk({ ledger: [
      ledgerRow(K1, { summary: summary(), push: pushOk() }),
      ledgerRow(K2, { summary: summary({ folderBytes: 700 }), push: pushOk({ removeLocal: false }) }),
      ledgerRow(K3, { summary: summary({ folderBytes: 50 }), push: { result: "upload-failed" } }),
    ] });
    expect(board().archiveTotals).toEqual({ courses: 3, uploaded: 2, removed: 1, bytesUploaded: 8000, bytesOnMac: 750, failed: 1 });
  });
  it("totals are zero when no course has a push row or a receipt", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)] });
    expect(board().archiveTotals).toEqual({ courses: 0, uploaded: 0, removed: 0, bytesUploaded: 0, bytesOnMac: 0, failed: 0 });
  });
  it("a receipt is found, and a failed push is failed", () => {
    makeRun(root, "a", {
      run: runFileJson(), ledger: [ledgerRow(K1, { push: pushOk() }), ledgerRow(K2, { push: { result: "verify-failed" } })],
      files: { [receiptFile(K1)]: receiptText(K1) },
    });
    const rows = Object.fromEntries(board().courses.map((c) => [c.key, c]));
    expect(rows[K1].archive).toMatchObject({ upload: "uploaded", local: "removed" });
    expect(rows[K2].archive).toMatchObject({ upload: "failed" });
  });
  it("removal asked, folder still there: removalIncomplete", () => {
    mk({ ledger: [ledgerRow(K2, { push: pushOk() })], files: { [receiptFile(K2)]: receiptText(K2) } });
    expect(board().courses.find((c) => c.key === K2)?.archive).toMatchObject({ upload: "uploaded", local: "present", removalIncomplete: true });
  });
  it("a receipt that is a link, too large, for another course or not JSON is ignored", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { push: pushOk() }), ledgerRow(K2, { push: pushOk() }), ledgerRow(K3, { push: pushOk() })],
      files: { [receiptFile(K2)]: receiptText(K1), [receiptFile(K3)]: "{not json" } });
    const real = path.join(root, "a", "real-receipt.json");
    fs.writeFileSync(real, receiptText(K1));
    fs.symlinkSync(real, path.join(root, "a", receiptFile(K1)));
    const rows = Object.fromEntries(board().courses.map((c) => [c.key, c.archive?.upload]));
    expect(rows).toEqual({ [K1]: "none", [K2]: "none", [K3]: "none" });
    fs.writeFileSync(path.join(root, "a", receiptFile(K2)), receiptText(K2, { pad: "x".repeat(2_100_000) }));
    resetPipelineCaches();
    expect(board().courses.find((c) => c.key === K2)?.archive?.upload).toBe("none");
  });
  it("a push folder that is a link is ignored", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { push: pushOk() })] });
    const other = path.join(root, "a", "other-push");
    fs.mkdirSync(other);
    fs.writeFileSync(path.join(other, `${K1}.json`), receiptText(K1));
    fs.symlinkSync(other, path.join(root, "a", "state", "push"));
    expect(board().courses[0].archive?.upload).toBe("none");
    expect(detail(K1).archive?.upload).toBe("none");
  });
  it("the receipt is re-read when it changes", () => {
    mk();
    expect(board().archiveTotals.bytesUploaded).toBe(8000);
    fs.writeFileSync(path.join(root, "a", receiptFile(K1)), receiptText(K1, { bytes: 1 }));
    expect(board().archiveTotals.bytesUploaded).toBe(4001);
  });
});

describe("course detail archive facts", () => {
  it("a removed course carries its saved facts and no run again", () => {
    mk();
    const d = detail(K1);
    expect(d).toMatchObject({
      name: "Archive Links", archive: { upload: "uploaded", local: "removed", files: 40, bytes: 4000, storageClass: "DEEP_ARCHIVE", pushedAt: "2026-12-10T22:00:00.000Z" },
      summary: {
        holes: 18, verdict: "ACCEPT-minor", perTier: { MINOR: 2 }, perCode: { GREEN_SMALL: 2 }, featureCounts: { green: 18 },
        relevance: { limitM: 50, dropped: { tree: 3 }, treesCut: 4, lines: 18 }, sources: { naipYear: 2024, lidarYear: 2021, treeSource: "lidar", demSource: "3dep-1m" },
      },
      rerun: { stages: [], reason: REMOVED_REASON },
    });
  });
  it("a course whose folder is gone and was never uploaded says so", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)] });
    expect(detail(K1)).toMatchObject({ archive: { upload: "none", local: "missing" }, rerun: { stages: [], reason: MISSING_REASON } });
  });
  it("a failed course with no folder gets the reason too", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { status: "failed", failureClass: "boom" })] });
    expect(detail(K1)).toMatchObject({ archive: { local: "present" }, rerun: { stages: [], reason: MISSING_REASON } });
  });
  it("a course with its folder keeps the usual run again and gets no reason", () => {
    mk({ run: runFileJson({ toRun: [K1, K2, K3], stagesArg: "seed,generate", worklist: null }) });
    const d = detail(K3);
    expect(d.archive).toMatchObject({ upload: "none", local: "present" });
    expect(d.rerun?.reason).toBeUndefined();
    expect(d.summary).toBeNull();
  });
  it("an uploaded course with its folder shows the upload facts", () => {
    mk();
    expect(detail(K2)).toMatchObject({ name: "Some Golf Links", archive: { upload: "uploaded", local: "present", bytes: 4000 } });
  });
});

describe("removed course: hole, merged and final answers", () => {
  it("say the local files were removed, not that the file is not ready", () => {
    mk();
    const gone = { ok: false, status: 404, error: GONE_404 };
    expect(loadHole(root, "a", K1, 1, opts())).toEqual(gone);
    expect(loadMerged(root, "a", K1, opts())).toEqual(gone);
    expect(loadFinal(root, "a", K1, opts())).toEqual(gone);
  });
  it("keep the usual messages for a course that is not removed", () => {
    mk();
    expect(loadHole(root, "a", K2, 5, opts())).toEqual({ ok: false, status: 404, error: "hole not ready" });
    expect(loadMerged(root, "a", K3, opts())).toEqual({ ok: false, status: 404, error: "merged shapes not ready" });
    expect(loadFinal(root, "a", K3, opts())).toEqual({ ok: false, status: 404, error: "final course not ready" });
  });
});

describe("nothing private reaches a response", () => {
  it("no manifest name, hash, error text or storage path in the board, the course or the 404 messages", () => {
    mk();
    const all = JSON.stringify([
      board(), detail(K1), detail(K2), loadHole(root, "a", K1, 1, opts()), loadMerged(root, "a", K1, opts()), loadFinal(root, "a", K1, opts()),
    ]);
    expect(all).not.toContain(MARK);
    expect(all).not.toContain("abab");
    expect(all).not.toContain("cdcd");
    expect(all).not.toContain("manifest");
    expect(all).not.toContain("rootSha256");
  });
  it("the summary name has vendor ids hidden BEFORE it is cut, so a cut never leaves a piece of one", () => {
    const name = `${"A".repeat(110)} ${V1} tail`; // the id starts at 111 and would be cut in the middle at 120
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { golfapiId: V1, summary: summary({ name }), push: pushOk() })] });
    const b = board().courses.find((c) => c.key === K1);
    const d = detail(K1);
    for (const shown of [b?.name, d.name, d.summary?.name]) {
      expect(shown).toBeTruthy();
      expect((shown as string).length).toBeLessThanOrEqual(120);
      expect(shown).not.toContain("FAKE");
      expect(shown).not.toContain("VENDOR");
    }
  });
  it("a course whose own id is unknown has its saved summary text withheld, on the board and on the course page", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { golfapiId: null, summary: summary({ name: "Secret Club Name", verdict: "SECRET-VERDICT" }), push: pushOk() })] });
    const all = JSON.stringify([board(), detail(K1)]);
    expect(all).not.toContain("Secret Club Name");
    expect(all).not.toContain("SECRET-VERDICT");
    expect(detail(K1).summary).toMatchObject({ name: null, verdict: null, holes: 18 });
  });
  it("a second board read with an unchanged ledger does not hide the names again; a changed ledger does", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { golfapiId: V1, summary: summary(), push: pushOk() })] });
    board();
    const before = summaryNameStats.computed;
    board();
    board();
    expect(summaryNameStats.computed).toBe(before);
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { golfapiId: V1, summary: summary({ name: "Other Links" }), push: pushOk() }), ledgerRow(K2)] });
    expect(board().courses.find((c) => c.key === K1)?.name).toBe("Other Links");
    expect(summaryNameStats.computed).toBe(before + 1);
  });
  it("the summary name has vendor ids hidden", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1, { summary: summary({ name: "Club FAKE-VENDOR-1 Course" }), push: pushOk() })] });
    const all = JSON.stringify([board(), detail(K1)]);
    expect(all).not.toContain("FAKE-VENDOR-1");
  });
});
