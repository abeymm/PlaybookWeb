import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { listQueue, loadCourse, saveOverrides, readLayerFile } from "../server";
import { copyFixture, FIXTURE_ROOT, K1, K2, poly } from "./helpers";

const at = "2026-11-20T10:00:00.000Z";
const accept = (itemId: string, hole: number) => ({ itemId, hole, action: "accept", candidateId: null, geometry: null, note: "", at });

describe("listQueue (fixture root, read-only)", () => {
  it("lists both courses, MAJOR course first", () => {
    const rows = listQueue(FIXTURE_ROOT);
    expect(rows.map((r) => r.key)).toEqual([K1, K2]);
    expect(rows[0]).toMatchObject({ name: "Fixture Pines", state: "TX", verdict: "HOLD", openItems: 3, totalItems: 3, topTier: "MAJOR" });
  });
  it("lists a missing root as empty", () => {
    expect(listQueue(path.join(FIXTURE_ROOT, "nope"))).toEqual([]);
  });
});

describe("loadCourse", () => {
  it("returns review, qc summary, course data without elevation, and empty overrides", () => {
    const r = loadCourse(FIXTURE_ROOT, K1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.review.items).toHaveLength(3);
    expect(r.payload.qc).toMatchObject({ verdict: "HOLD", findingCount: 4 });
    expect(r.payload.overrides.decisions).toEqual([]);
    expect(Array.isArray(r.payload.course)).toBe(true);
  });
  it("404-style error for a missing course, error for a bad key", () => {
    expect(loadCourse(FIXTURE_ROOT, "33333333-3333-4333-8333-333333333333")).toMatchObject({ ok: false, status: 404 });
    expect(loadCourse(FIXTURE_ROOT, "../x")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("saveOverrides (temp copy)", () => {
  it("writes the override file outside the run folder and never touches generated files", () => {
    const root = copyFixture();
    const before = fs.readFileSync(path.join(root, "runs", K1, "review", "review.json"), "utf8");
    const r = saveOverrides(root, K1, { decisions: [accept("h03-flag-TEE_OFF_HOLE", 3)], courseApproved: false }, at);
    expect(r.ok).toBe(true);
    const file = path.join(root, "overrides", `${K1}.json`);
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(saved).toMatchObject({ schema: 1, courseKey: K1, updatedAt: at, courseApproved: false, approvedAt: null });
    expect(saved.decisions).toHaveLength(1);
    expect(fs.readFileSync(path.join(root, "runs", K1, "review", "review.json"), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(root, "runs", K1, "overrides"))).toBe(false);
    expect(fs.existsSync(path.join(root, "overrides", `${K1}.prev.json`))).toBe(false);
  });
  it("keeps the previous file as .prev.json on the second write", () => {
    const root = copyFixture();
    saveOverrides(root, K1, { decisions: [accept("h03-flag-TEE_OFF_HOLE", 3)], courseApproved: false }, at);
    saveOverrides(root, K1, { decisions: [accept("h03-flag-TEE_OFF_HOLE", 3), accept("h12-green", 12)], courseApproved: false }, at);
    const prev = JSON.parse(fs.readFileSync(path.join(root, "overrides", `${K1}.prev.json`), "utf8"));
    expect(prev.decisions).toHaveLength(1);
  });
  it("rejects invalid bodies with 400 and writes nothing", () => {
    const root = copyFixture();
    const bad: unknown[] = [
      null, [], { decisions: "x", courseApproved: false }, { decisions: [], courseApproved: "y" },
      { decisions: [accept("nope", 1)], courseApproved: false },
      { decisions: [accept("h12-green", 99)], courseApproved: false },
      { decisions: [{ ...accept("h12-green", 12), action: "choose", candidateId: "ghost" }], courseApproved: false },
      { decisions: [{ ...accept("h07-green", 7), action: "redraw", geometry: { type: "Polygon", coordinates: [] } }], courseApproved: false },
      { decisions: [accept("h12-green", 12), accept("h12-green", 12)], courseApproved: false },
      { decisions: [accept("h12-green", 12)], courseApproved: true },
      { decisions: [{ ...accept("h12-green", 12), action: "redraw", geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]] } }], courseApproved: false },
    ];
    for (const b of bad) expect(saveOverrides(root, K1, b, at), JSON.stringify(b)).toMatchObject({ ok: false, status: 400 });
    expect(fs.existsSync(path.join(root, "overrides"))).toBe(false);
  });
  it("accepts choose and redraw, and approval once nothing is open", () => {
    const root = copyFixture();
    const all = [
      { ...accept("h07-green", 7), action: "choose", candidateId: "osm" },
      { ...accept("h12-green", 12), action: "redraw", geometry: poly(-121.95, 36.567) },
      accept("h03-flag-TEE_OFF_HOLE", 3),
    ];
    const r = saveOverrides(root, K1, { decisions: all, courseApproved: true }, at);
    expect(r.ok && r.doc.approvedAt).toBe(at);
    const again = saveOverrides(root, K1, { decisions: all, courseApproved: true }, "2026-11-21T00:00:00.000Z");
    expect(again.ok && again.doc.approvedAt).toBe(at); // stamped once
    const loaded = loadCourse(root, K1);
    expect(loaded.ok && loaded.payload.overrides.courseApproved).toBe(true);
  });
  it("refuses a bad key", () => {
    expect(saveOverrides(copyFixture(), "../evil", { decisions: [], courseApproved: false }, at)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("readLayerFile", () => {
  it("serves named layers with their content type, nothing else", () => {
    const a = readLayerFile(FIXTURE_ROOT, K1, "aerial");
    expect(a).toMatchObject({ ok: true, contentType: "image/jpeg" });
    expect(a.ok && a.bytes.length).toBeGreaterThan(100);
    expect(readLayerFile(FIXTURE_ROOT, K1, "hillshade")).toMatchObject({ ok: true, contentType: "image/png" });
    expect(readLayerFile(FIXTURE_ROOT, K2, "hillshade")).toMatchObject({ ok: false, status: 404 });
    expect(readLayerFile(FIXTURE_ROOT, K1, "review.json")).toMatchObject({ ok: false, status: 404 });
    expect(readLayerFile(FIXTURE_ROOT, "../x", "aerial")).toMatchObject({ ok: false, status: 400 });
  });
  it("refuses a symlink that escapes the review folder", () => {
    const root = copyFixture();
    const outside = path.join(root, "secret.txt"); fs.writeFileSync(outside, "s");
    const link = path.join(root, "runs", K1, "review", "link.png");
    fs.symlinkSync(outside, link);
    const rv = path.join(root, "runs", K1, "review", "review.json");
    const d = JSON.parse(fs.readFileSync(rv, "utf8")); d.layers.hillshade.file = "link.png";
    fs.writeFileSync(rv, JSON.stringify(d));
    expect(readLayerFile(root, K1, "hillshade")).toMatchObject({ ok: false, status: 404 });
  });
});
