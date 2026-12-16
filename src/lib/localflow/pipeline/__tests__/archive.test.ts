import { describe, it, expect } from "vitest";
import { archiveTotals, deriveArchive, parseReceipt, type PushReceipt } from "../archive";
import type { LedgerRow } from "../ledger";
import type { CourseSummary, PushRecord } from "../types";
import { K1, K2 } from "./helpers";

const push = (over: Partial<PushRecord> = {}): PushRecord => ({ result: "ok", files: 3, bytes: 30, storageClass: "DEEP_ARCHIVE", seconds: 1, keptForReview: false, removeLocal: false, ...over });
const summary = (over: Partial<CourseSummary> = {}): CourseSummary => ({
  name: "Links", holes: 18, holeFiles: 18, verdict: "ACCEPT", guardSetVersion: "1", perTier: { MINOR: 1 }, perCode: {}, needsReview: false, openItems: 0,
  sources: { naipYear: null, lidarYear: null, cutoutYear: null, treeSource: null, demSource: null }, relevance: null, featureCounts: {}, folderBytes: 500, folderFiles: 5, ...over,
});
const row = (attempt: number, over: Partial<LedgerRow> = {}): LedgerRow => ({ key: K1, attempt, started: null, ended: null, seconds: null, status: "ok", failureClass: null, ...over });
const receipt = (attempt: number, over: Partial<PushReceipt> = {}): PushReceipt => ({ attempt, pushedAt: "2026-12-12T10:00:00.000Z", storageClass: "DEEP_ARCHIVE", files: 40, bytes: 4000, ...over });

describe("deriveArchive", () => {
  it("no rows, no receipt: nothing to say", () => {
    expect(deriveArchive([], null, true)).toEqual({
      upload: "none", where: "archive", local: "present", keptForReview: false, removalAsked: false, removalIncomplete: false,
      files: null, bytes: null, storageClass: null, pushedAt: null, summary: null,
    });
  });
  it("an ok row without a push object", () => {
    expect(deriveArchive([row(1)], null, true)).toMatchObject({ upload: "none", local: "present" });
  });
  it("a dry run and no receipt is a trial", () => {
    expect(deriveArchive([row(1, { push: push({ result: "dry-run" }) })], null, true)).toMatchObject({ upload: "trial", local: "present" });
  });
  it("a skipped push is nothing", () => {
    expect(deriveArchive([row(1, { push: push({ result: "skipped-no-verdict" }) })], null, true).upload).toBe("none");
  });
  it("uploaded and the folder is still there", () => {
    const a = deriveArchive([row(1, { push: push() })], receipt(1), true);
    expect(a).toMatchObject({ upload: "uploaded", local: "present", files: 40, bytes: 4000, storageClass: "DEEP_ARCHIVE", pushedAt: "2026-12-12T10:00:00.000Z", removalIncomplete: false });
  });
  it("uploaded and the folder is gone", () => {
    const a = deriveArchive([row(1, { push: push({ removeLocal: true }) })], receipt(1), false);
    expect(a).toMatchObject({ upload: "uploaded", local: "removed", removalAsked: true, removalIncomplete: false });
  });
  it("run again after the upload: changed", () => {
    const a = deriveArchive([row(1, { push: push() }), row(2)], receipt(1), true);
    expect(a).toMatchObject({ upload: "changed", local: "present", files: 40 });
  });
  it("changed and the folder is gone: missing", () => {
    expect(deriveArchive([row(1, { push: push() }), row(2)], receipt(1), false).local).toBe("missing");
  });
  it("a failed push on the newest row is failed, even with an older receipt", () => {
    const rows = [row(1, { push: push() }), row(2, { push: push({ result: "verify-failed" }) })];
    expect(deriveArchive(rows, receipt(1), true).upload).toBe("failed");
    for (const result of ["upload-failed", "verify-failed", "refused", "marker-failed", "receipt-failed"] as const) {
      expect(deriveArchive([row(1, { push: push({ result }) })], null, true).upload).toBe("failed");
    }
  });
  it("a failed push on an older row does not count", () => {
    const rows = [row(1, { push: push({ result: "upload-failed" }) }), row(2, { push: push() })];
    expect(deriveArchive(rows, receipt(2), true).upload).toBe("uploaded");
  });
  it("a dry run after a real upload leaves it uploaded", () => {
    const rows = [row(1, { push: push() }), row(1, { push: push({ result: "dry-run" }) })];
    expect(deriveArchive(rows, receipt(1), true).upload).toBe("uploaded");
  });
  it("a receipt with no ok row matches nothing", () => {
    expect(deriveArchive([], receipt(1), true).upload).toBe("none");
    expect(deriveArchive([row(1, { status: "failed" })], receipt(1), true).upload).toBe("none");
  });
  it("a receipt for a later attempt than any ok row matches nothing", () => {
    expect(deriveArchive([row(1)], receipt(3), true).upload).toBe("none");
  });
  describe("history", () => {
    const failedPush = (): Partial<LedgerRow> => ({ status: "failed", push: push({ result: "upload-failed" }) });
    it("a failed push stays failed after a later failure that has no push (no receipt)", () => {
      const rows = [row(1, { push: push() }), row(2, failedPush()), row(3, { status: "failed" })];
      expect(deriveArchive(rows, null, true).upload).toBe("failed");
      expect(deriveArchive([row(1, failedPush()), row(2, { status: "failed" }), row(3, { status: "failed" })], null, true).upload).toBe("failed");
    });
    it("a failed push newer than the receipt stays failed, also after rows without a push", () => {
      expect(deriveArchive([row(1, { push: push() }), row(2, failedPush()), row(3, { status: "failed" })], receipt(1), true).upload).toBe("failed");
    });
    it("uploaded attempt 1, attempt 2 fails in the course step with no push, receipt 1: still uploaded", () => {
      expect(deriveArchive([row(1, { push: push() }), row(2, { status: "failed" })], receipt(1), true).upload).toBe("uploaded");
    });
    it("a later ok push or a receipt for a newer attempt ends the failure", () => {
      expect(deriveArchive([row(1, failedPush()), row(2, { push: push() }), row(3, { status: "failed" })], receipt(2), true).upload).toBe("uploaded");
      expect(deriveArchive([row(1, failedPush()), row(2, { status: "failed" })], receipt(2), true).upload).toBe("none");
    });
    it("a receipt for attempt 2 when the newest ok row is attempt 1 matches nothing", () => {
      expect(deriveArchive([row(1, { push: push() }), row(2, { status: "failed" })], receipt(2), true).upload).toBe("none");
    });
    it("the row of the receipt's attempt must carry an ok push", () => {
      expect(deriveArchive([row(1, { push: push({ result: "skipped-no-verdict" }) })], receipt(1), true).upload).toBe("none");
      expect(deriveArchive([row(1)], receipt(1), true).upload).toBe("none");
      expect(deriveArchive([row(1, { push: push({ result: "dry-run" }) })], receipt(1), true).upload).toBe("none");
      expect(deriveArchive([row(1, { push: push({ result: "dry-run" }) }), row(1, { push: push() })], receipt(1), true).upload).toBe("uploaded");
    });
  });
  it("the folder is missing and nothing was uploaded", () => {
    expect(deriveArchive([row(1)], null, false)).toMatchObject({ upload: "none", local: "missing" });
    expect(deriveArchive([row(1, { push: push({ result: "dry-run" }) })], null, false)).toMatchObject({ upload: "trial", local: "missing" });
  });
  it("a course with no ok row and no folder says nothing about the folder", () => {
    expect(deriveArchive([row(1, { status: "failed" })], null, false).local).toBe("present");
  });
  it("removal asked, not kept for review, the folder still there: incomplete", () => {
    const a = deriveArchive([row(1, { push: push({ removeLocal: true }) })], receipt(1), true);
    expect(a).toMatchObject({ removalAsked: true, removalIncomplete: true, keptForReview: false });
  });
  it("kept for review is never incomplete", () => {
    const a = deriveArchive([row(1, { push: push({ removeLocal: true, keptForReview: true }) })], receipt(1), true);
    expect(a).toMatchObject({ removalAsked: true, keptForReview: true, removalIncomplete: false });
  });
  it("a failed or dry push that asked for removal does not raise incomplete", () => {
    expect(deriveArchive([row(1, { push: push({ result: "verify-failed", removeLocal: true }) })], null, true)).toMatchObject({ removalAsked: false, removalIncomplete: false });
    expect(deriveArchive([row(1, { push: push({ result: "dry-run", removeLocal: true }) })], null, true).removalIncomplete).toBe(false);
  });
  it("keptForReview and removal come from the newest ok push row", () => {
    const rows = [row(1, { push: push({ keptForReview: true }) }), row(2, { push: push({ removeLocal: true }) })];
    expect(deriveArchive(rows, receipt(2), true)).toMatchObject({ keptForReview: false, removalAsked: true, removalIncomplete: true });
  });
  it("a newer ok attempt clears an old removal ask", () => {
    const rows = [row(1, { push: push({ removeLocal: true }) }), row(2)];
    expect(deriveArchive(rows, receipt(1), true).removalIncomplete).toBe(false);
  });
  it("the summary is the newest ok row's non-empty one, else the newest row's", () => {
    const a = summary({ name: "A" });
    const b = summary({ name: "B" });
    const empty = summary({ name: null, holes: null, verdict: null, perTier: {}, folderBytes: null });
    expect(deriveArchive([row(1, { summary: a }), row(2, { summary: b })], null, true).summary?.name).toBe("B");
    expect(deriveArchive([row(1, { summary: a }), row(2, { summary: empty })], null, true).summary?.name).toBe("A");
    expect(deriveArchive([row(1, { summary: a }), row(2, { status: "failed", summary: b })], null, true).summary?.name).toBe("A");
    expect(deriveArchive([row(1, { status: "failed", summary: a })], null, true).summary?.name).toBe("A");
    expect(deriveArchive([row(1, { summary: empty })], null, true).summary).toBeNull();
  });
});

describe("parseReceipt", () => {
  const full = { schema: 1, courseKey: K1, attempt: 2, ended: "x", pushedAt: "2026-12-12T10:00:00.000Z", storageClass: "DEEP_ARCHIVE", files: 40, bytes: 4000, rootSha256: "ab".repeat(32), manifestSha256: "cd".repeat(32), manifest: { files: [{ rel: "secret-marker/holes/01.json" }] } };
  it("picks only the five allowed fields", () => {
    const r = parseReceipt(full, K1);
    expect(r).toEqual({ attempt: 2, pushedAt: "2026-12-12T10:00:00.000Z", storageClass: "DEEP_ARCHIVE", files: 40, bytes: 4000 });
    expect(JSON.stringify(r)).not.toMatch(/secret-marker|abab|cdcd/);
  });
  it("needs an integer attempt", () => {
    expect(parseReceipt({ ...full, attempt: "2" }, K1)).toBeNull();
    expect(parseReceipt({ ...full, attempt: -1 }, K1)).toBeNull();
    expect(parseReceipt({ ...full, attempt: 1.5 }, K1)).toBeNull();
    expect(parseReceipt([1], K1)).toBeNull();
    expect(parseReceipt(null, K1)).toBeNull();
  });
  it("a receipt for another course is refused", () => {
    expect(parseReceipt({ ...full, courseKey: K2 }, K1)).toBeNull();
    expect(parseReceipt({ attempt: 1 }, K1)).toEqual({ attempt: 1, pushedAt: null, storageClass: null, files: null, bytes: null });
  });
  it("pushedAt is always written back as an ISO time, so free text cannot ride along", () => {
    expect(parseReceipt({ attempt: 1, pushedAt: "2026-12-12T10:00:00Z" }, K1)?.pushedAt).toBe("2026-12-12T10:00:00.000Z");
    const odd = parseReceipt({ attempt: 1, pushedAt: "secret-bucket (2026-12-12T10:00:00Z)" }, K1)?.pushedAt;
    expect(odd === null || /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(odd ?? "")).toBe(true);
    expect(parseReceipt({ attempt: 1, pushedAt: "x".repeat(60) }, K1)?.pushedAt).toBeNull();
  });
  it("bad optional fields become null", () => {
    expect(parseReceipt({ ...full, pushedAt: "not a date", storageClass: "a b c!", files: -3, bytes: "9" }, K1)).toEqual({ attempt: 2, pushedAt: null, storageClass: null, files: null, bytes: null });
  });
});

describe("archiveTotals", () => {
  const facts = (over: Record<string, unknown>, folderBytes: number | null = null) => ({ ...deriveArchive([row(1)], null, true), ...over, summary: folderBytes === null ? null : summary({ folderBytes }) });
  it("counts uploaded, removed and failed, and sums bytes", () => {
    const t = archiveTotals([
      { archive: facts({ upload: "uploaded", local: "removed", bytes: 100 }, 900), folderExists: false },
      { archive: facts({ upload: "changed", local: "present", bytes: 50 }, 70), folderExists: true },
      { archive: facts({ upload: "failed" }, 30), folderExists: true },
      { archive: facts({ upload: "trial" }), folderExists: true },
    ]);
    expect(t).toEqual({ courses: 4, uploaded: 2, removed: 1, bytesUploaded: 150, bytesOnMac: 100, failed: 1 }); // uploaded = archive copy exists (uploaded or changed), like bytesUploaded
  });
  it("is all zero for no courses", () => {
    expect(archiveTotals([])).toEqual({ courses: 0, uploaded: 0, removed: 0, bytesUploaded: 0, bytesOnMac: 0, failed: 0 });
  });
});
