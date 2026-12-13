import { describe, it, expect } from "vitest";
import { archiveChips, formatBytes, GONE_404, MISSING_REASON, REMOVED_REASON, removedPanelText, sourceLines, totalsLine, uploadFacts } from "../archiveText";
import type { ArchiveTotals, BoardArchive, CourseArchive, SummarySources } from "../types";

const board = (over: Partial<BoardArchive> = {}): BoardArchive => ({ upload: "none", local: "present", keptForReview: false, removalIncomplete: false, holes: null, ...over });
const totals = (over: Partial<ArchiveTotals> = {}): ArchiveTotals => ({ courses: 3, uploaded: 2, removed: 1, bytesUploaded: 3 * 2 ** 30, bytesOnMac: 2 ** 29, failed: 0, ...over });

describe("archiveChips", () => {
  it("says nothing for none", () => {
    expect(archiveChips(board())).toEqual([]);
  });
  it("one chip per state", () => {
    expect(archiveChips(board({ upload: "uploaded" })).map((c) => c.text)).toEqual(["Uploaded"]);
    expect(archiveChips(board({ upload: "uploaded", local: "removed" })).map((c) => c.text)).toEqual(["Uploaded · local files removed"]);
    expect(archiveChips(board({ upload: "uploaded", keptForReview: true })).map((c) => c.text)).toEqual(["Uploaded · kept for review"]);
    expect(archiveChips(board({ upload: "changed" })).map((c) => c.text)).toEqual(["Changed since upload"]);
    expect(archiveChips(board({ upload: "failed" })).map((c) => c.text)).toEqual(["Upload failed"]);
    expect(archiveChips(board({ upload: "trial" })).map((c) => c.text)).toEqual(["Trial only"]);
  });
  it("adds the removal warning, even with no upload chip", () => {
    expect(archiveChips(board({ upload: "uploaded", removalIncomplete: true })).map((c) => c.text)).toEqual(["Uploaded", "Removal not finished"]);
    expect(archiveChips(board({ removalIncomplete: true })).map((c) => c.text)).toEqual(["Removal not finished"]);
  });
});

describe("formatBytes", () => {
  it("formats sizes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(5 * 2 ** 20)).toBe("5.0 MiB");
    expect(formatBytes(3 * 2 ** 30)).toBe("3.0 GiB");
    expect(formatBytes(2 ** 41)).toBe("2.0 TiB");
    expect(formatBytes(null)).toBe("–");
  });
  it("totals pick the unit by size", () => {
    expect(totalsLine(totals({ bytesUploaded: 0.1 * 2 ** 30, bytesOnMac: 0 }))).toContain("102.4 MiB uploaded · 0 B still on this Mac");
  });
});

describe("totalsLine", () => {
  it("is null when no course has a push row or a receipt", () => {
    expect(totalsLine(totals({ courses: 0 }))).toBeNull();
  });
  it("reads as one line", () => {
    expect(totalsLine(totals())).toBe("Uploaded 2 · local files removed 1 · 3.0 GiB uploaded · 512.0 MiB still on this Mac");
  });
  it("names failed uploads only when there are some", () => {
    expect(totalsLine(totals({ failed: 1 }))).toMatch(/ · 1 upload failed$/);
    expect(totalsLine(totals({ failed: 2 }))).toMatch(/ · 2 uploads failed$/);
  });
});

describe("removedPanelText", () => {
  it("names the day when known", () => {
    expect(removedPanelText("2026-12-12T12:00:00.000Z")).toMatch(/^This course was uploaded on .+\. Its local files are not on this Mac\. Hole maps and shapes cannot be shown\. Bringing a course back from the archive is not built yet\.$/);
  });
  it("leaves the day out when unknown or not a date", () => {
    const plain = "This course was uploaded. Its local files are not on this Mac. Hole maps and shapes cannot be shown. Bringing a course back from the archive is not built yet.";
    expect(removedPanelText(null)).toBe(plain);
    expect(removedPanelText("nonsense")).toBe(plain);
  });
});

describe("uploadFacts", () => {
  const a = (over: Partial<CourseArchive> = {}): CourseArchive => ({
    upload: "uploaded", local: "present", keptForReview: false, removalAsked: false, removalIncomplete: false, files: 40, bytes: 2048, storageClass: "DEEP_ARCHIVE", pushedAt: "2026-12-12T12:00:00.000Z", ...over,
  });
  it("lists only what is known", () => {
    expect(uploadFacts(a({ pushedAt: null }))).toBe("40 files · 2.0 KiB · DEEP_ARCHIVE");
    expect(uploadFacts(a({ files: null, bytes: null, storageClass: null, pushedAt: null }))).toBe("");
    expect(uploadFacts(a({ files: 1, bytes: null, storageClass: null, pushedAt: null }))).toBe("1 file");
  });
  it("ends with the upload time when known", () => {
    expect(uploadFacts(a())).toMatch(/^40 files · 2\.0 KiB · DEEP_ARCHIVE · .+/);
  });
});

describe("sourceLines", () => {
  const s = (over: Partial<SummarySources> = {}): SummarySources => ({ naipYear: 2024, lidarYear: 2021, cutoutYear: 2024, treeSource: "lidar", demSource: "3dep-1m", ...over });
  it("names the present sources", () => {
    expect(sourceLines(s())).toEqual(["Picture year: 2024", "Cut-out picture year: 2024", "Lidar year: 2021", "Tree source: lidar", "Elevation source: 3dep-1m"]);
  });
  it("leaves out the missing ones", () => {
    expect(sourceLines(s({ lidarYear: null, treeSource: null }))).toEqual(["Picture year: 2024", "Cut-out picture year: 2024", "Elevation source: 3dep-1m"]);
    expect(sourceLines(s({ naipYear: null, lidarYear: null, cutoutYear: null, treeSource: null, demSource: null }))).toEqual([]);
  });
});

describe("the words that must be true in every case", () => {
  it("say only what the console knows: the course was uploaded, its files are not here", () => {
    expect(REMOVED_REASON).toBe("This course was uploaded and its local files are not on this Mac. Run again is not possible until it is brought back.");
    expect(MISSING_REASON).toBe("The course files are not on this Mac.");
    expect(GONE_404).toBe("local files are not on this Mac");
    for (const t of [REMOVED_REASON, MISSING_REASON, GONE_404, removedPanelText(null)]) expect(t).not.toMatch(/were removed/);
  });
});
