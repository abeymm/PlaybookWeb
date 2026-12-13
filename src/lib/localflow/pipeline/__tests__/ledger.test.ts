import { describe, it, expect } from "vitest";
import { parseLedger } from "../ledger";
import { parseSummary } from "../ledgerArchive";
import { K1, K2, V1, V2, ledgerRow } from "./helpers";

const line = (o: Record<string, unknown>) => JSON.stringify(o);

describe("parseLedger", () => {
  it("parses rows and keeps the vendor id out of them", () => {
    const { rows, vendorIds } = parseLedger(line(ledgerRow(K1)) + "\n");
    expect(rows).toEqual([{ key: K1, attempt: 1, started: expect.any(String), ended: expect.any(String), seconds: 600, status: "ok", failureClass: null }]);
    expect(JSON.stringify(rows)).not.toContain(V1);
    expect(vendorIds.get(K1)).toBe(V1);
  });
  it("skips blank, broken and half-written last lines without throwing", () => {
    const text = [line(ledgerRow(K1)), "", "not json", line(ledgerRow(K2, { golfapiId: V2 })), '{"key":"' + K1 + '","att'].join("\n");
    const { rows } = parseLedger(text);
    expect(rows.map((r) => r.key)).toEqual([K1, K2]);
  });
  it("skips rows without a valid key or status", () => {
    const text = [line(ledgerRow("bad key")), line(ledgerRow(K1, { status: undefined })), line(ledgerRow(K1, { status: 5 })), JSON.stringify([1])].join("\n");
    expect(parseLedger(text).rows).toEqual([]);
  });
  it("keeps unknown status and failureClass strings", () => {
    const { rows } = parseLedger(line(ledgerRow(K1, { status: "weird", failureClass: "x-y" })));
    expect(rows[0]).toMatchObject({ status: "weird", failureClass: "x-y" });
  });
  it("keeps file order, tolerates missing optional fields", () => {
    const { rows } = parseLedger(line({ key: K1, status: "failed" }) + "\n" + line({ key: K1, status: "ok", attempt: 2 }));
    expect(rows.map((r) => r.status)).toEqual(["failed", "ok"]);
    expect(rows[0]).toMatchObject({ attempt: 0, started: null, ended: null, seconds: null, failureClass: null });
  });
  it("records no vendor id when absent", () => {
    expect(parseLedger(line({ key: K1, status: "ok" })).vendorIds.size).toBe(0);
  });
});

describe("parseLedger summary and push", () => {
  const rowOf = (over: Record<string, unknown>) => parseLedger(line(ledgerRow(K1, over))).rows[0];
  const summary = {
    schema: 1, name: "  Some Golf Links  ", holes: 18, holeFiles: 18, verdict: "ACCEPT-minor", guardSetVersion: 7,
    perTier: { MINOR: 2, INFO: 1 }, perCode: { GREEN_SMALL: 2 }, needsReview: false, openItems: 0,
    sources: { naipYear: 2024, lidarYear: 2021, treeSource: "lidar", demSource: "3dep-1m", cutoutYear: 2024 },
    relevance: { limitM: 50, dropped: { tree: 3 }, treesCut: 4, lines: 18, cut: { rough: 2 }, added: {}, floorM2: 4, keptWhole: {} },
    featureCounts: { green: 18, bunker: 40 }, folderBytes: 123456, folderFiles: 99,
  };
  it("a row without them has neither key", () => {
    expect(Object.keys(rowOf({}))).not.toContain("summary");
    expect(Object.keys(rowOf({}))).not.toContain("push");
  });
  it("picks a well formed summary", () => {
    expect(rowOf({ summary }).summary).toEqual({
      name: "Some Golf Links", holes: 18, holeFiles: 18, verdict: "ACCEPT-minor", guardSetVersion: "7",
      perTier: { MINOR: 2, INFO: 1 }, perCode: { GREEN_SMALL: 2 }, needsReview: false, openItems: 0,
      sources: { naipYear: 2024, lidarYear: 2021, cutoutYear: 2024, treeSource: "lidar", demSource: "3dep-1m" },
      relevance: { limitM: 50, dropped: { tree: 3 }, treesCut: 4, lines: 18, cut: { rough: 2 }, added: {}, floorM2: 4, keptWhole: {} },
      featureCounts: { green: 18, bunker: 40 }, folderBytes: 123456, folderFiles: 99,
    });
  });
  it("drops wrong types and bad numbers field by field", () => {
    const s = rowOf({ summary: { name: 5, holes: 0, holeFiles: -1, verdict: {}, perTier: { MINOR: -1, INFO: 1.5, FAIL: 2 }, perCode: [1], needsReview: "yes", openItems: 1.5,
      sources: { naipYear: "2024", lidarYear: 99999, treeSource: 5 }, relevance: { limitM: "x" }, featureCounts: { "bad key!": 3, green: 1 }, folderBytes: Number.NaN } }).summary;
    expect(s).toMatchObject({ name: null, holes: null, holeFiles: null, verdict: null, perTier: { FAIL: 2 }, perCode: {}, needsReview: null, openItems: null,
      sources: { naipYear: null, lidarYear: null, treeSource: null }, relevance: null, featureCounts: { green: 1 }, folderBytes: null });
  });
  it("caps maps at 100 entries, cuts the name and drops over-long labels", () => {
    const big = Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`C${i}`, i]));
    const s = rowOf({ summary: { perCode: big, name: "n".repeat(500), verdict: "V".repeat(500) } }).summary;
    expect(Object.keys(s?.perCode ?? {})).toHaveLength(100);
    expect((s?.name ?? "").length).toBeLessThanOrEqual(500); // the cut to 120 comes after the ids are hidden (server.ts)
    expect((s?.name ?? "").length).toBeGreaterThan(120);
    expect(s?.verdict).toBeNull();
  });
  it("a summary that is not an object is dropped", () => {
    expect(Object.keys(rowOf({ summary: "x" }))).not.toContain("summary");
    expect(Object.keys(rowOf({ summary: [1] }))).not.toContain("summary");
  });
  it("picks a push object and never its error text", () => {
    const p = rowOf({ push: { result: "ok", files: 10, bytes: 2048, storageClass: "DEEP_ARCHIVE", seconds: 12.5, error: "bucket secret-bucket failed", keptForReview: true, removeLocal: true } }).push;
    expect(p).toEqual({ result: "ok", files: 10, bytes: 2048, storageClass: "DEEP_ARCHIVE", seconds: 12.5, keptForReview: true, removeLocal: true });
    expect(JSON.stringify(p)).not.toContain("secret-bucket");
  });
  it("defaults the flags to false and drops bad numbers", () => {
    expect(rowOf({ push: { result: "dry-run", files: -1, bytes: "x", seconds: -2, keptForReview: "yes" } }).push).toEqual({
      result: "dry-run", files: null, bytes: null, storageClass: null, seconds: null, keptForReview: false, removeLocal: false,
    });
  });
  it("an unknown result drops the push object", () => {
    expect(Object.keys(rowOf({ push: { result: "weird" } }))).not.toContain("push");
    expect(Object.keys(rowOf({ push: {} }))).not.toContain("push");
    expect(Object.keys(rowOf({ push: 5 }))).not.toContain("push");
  });
  it("accepts every known result", () => {
    for (const result of ["ok", "dry-run", "upload-failed", "verify-failed", "refused", "marker-failed", "receipt-failed", "skipped-no-verdict"]) {
      expect(rowOf({ push: { result } }).push?.result).toBe(result);
    }
  });
});

describe("summary sources: long plain sentences", () => {
  const DEM = "USGS 3DEP 1 m lidar DEM, AWS prd-tnm tiles (resampled to the request grid)";
  it("keeps a 78-character elevation sentence", () => {
    expect(DEM.length).toBeGreaterThan(60);
    expect(parseSummary({ sources: { demSource: DEM } })?.sources.demSource).toBe(DEM);
  });
  it("drops text over 160 characters, vendor ids and odd characters", () => {
    const s = parseSummary({ sources: { demSource: "a".repeat(161), treeSource: "tiles 123456" } });
    expect(s?.sources.demSource).toBeNull();
    expect(s?.sources.treeSource).toBeNull();
    expect(parseSummary({ sources: { demSource: "x <b>y</b>" } })?.sources.demSource).toBeNull();
  });
});
