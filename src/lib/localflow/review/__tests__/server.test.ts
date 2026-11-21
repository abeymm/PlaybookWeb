import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { listQueue, loadCourse, saveOverrides, readLayerFile } from "../server";
import { copyFixture, FIXTURE_ROOT, K1, K2, poly } from "./helpers";

const at = "2026-11-20T10:00:00.000Z";
const accept = (itemId: string, hole: number): Record<string, unknown> => ({ itemId, hole, action: "accept", candidateId: null, geometry: null, note: "", at });

/** An accept on a green item carries the item's default candidate (C1). Both fixture greens default to "model". */
const acceptG = (itemId: string, hole: number): Record<string, unknown> => ({ ...accept(itemId, hole), candidateId: "model" });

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
    expect(r.payload.overrides?.decisions).toEqual([]);
    expect(r.payload.overridesError).toBeNull();
    expect(Array.isArray(r.payload.course)).toBe(true);
  });
  it("404-style error for a missing course, error for a bad key", () => {
    expect(loadCourse(FIXTURE_ROOT, "33333333-3333-4333-8333-333333333333")).toMatchObject({ ok: false, status: 404 });
    expect(loadCourse(FIXTURE_ROOT, "../x")).toMatchObject({ ok: false, status: 400 });
  });
});

describe("saveOverrides (temp copy, patch API)", () => {
  const file = (root: string) => path.join(root, "overrides", `${K1}.json`);
  const read = (root: string) => JSON.parse(fs.readFileSync(file(root), "utf8"));
  const patch = (rev: number, d: unknown) => ({ rev, decision: d });

  it("writes only the override file, with rev 1, outside the run folder", () => {
    const root = copyFixture();
    const before = fs.readFileSync(path.join(root, "runs", K1, "review", "review.json"), "utf8");
    const r = saveOverrides(root, K1, patch(0, accept("h03-flag-TEE_OFF_HOLE", 3)), at);
    expect(r.ok).toBe(true);
    expect(read(root)).toMatchObject({ schema: 1, courseKey: K1, rev: 1, updatedAt: at, courseApproved: false, approvedAt: null, orphaned: [] });
    expect(read(root).decisions).toHaveLength(1);
    expect(fs.readFileSync(path.join(root, "runs", K1, "review", "review.json"), "utf8")).toBe(before);
    expect(fs.existsSync(path.join(root, "runs", K1, "overrides"))).toBe(false);
    expect(fs.readdirSync(path.join(root, "overrides")).filter((n) => n.includes(".tmp"))).toEqual([]);
  });
  it("copies the current file to history/ before every write, never overwriting", () => {
    const root = copyFixture();
    saveOverrides(root, K1, patch(0, accept("h03-flag-TEE_OFF_HOLE", 3)), at);
    saveOverrides(root, K1, patch(1, acceptG("h12-green", 12)), at); // same timestamp on purpose
    saveOverrides(root, K1, patch(2, acceptG("h07-green", 7)), at);
    const hist = fs.readdirSync(path.join(root, "overrides", "history")).filter((n) => n.startsWith(K1));
    expect(hist).toHaveLength(2);
    const revs = hist.map((n) => JSON.parse(fs.readFileSync(path.join(root, "overrides", "history", n), "utf8")).rev).sort();
    expect(revs).toEqual([1, 2]);
  });
  it("a stale rev gives 409 and writes nothing", () => {
    const root = copyFixture();
    saveOverrides(root, K1, patch(0, accept("h03-flag-TEE_OFF_HOLE", 3)), at);
    const stale = saveOverrides(root, K1, patch(0, acceptG("h12-green", 12)), at);
    expect(stale).toMatchObject({ ok: false, status: 409 });
    expect(read(root).rev).toBe(1);
    expect(read(root).decisions).toHaveLength(1);
  });
  it("replaces the decision for the same item", () => {
    const root = copyFixture();
    saveOverrides(root, K1, patch(0, acceptG("h12-green", 12)), at);
    saveOverrides(root, K1, patch(1, { ...accept("h12-green", 12), action: "reject" }), at);
    expect(read(root).decisions).toEqual([expect.objectContaining({ itemId: "h12-green", action: "reject" })]);
  });
  it("rejects invalid patches with 400 and writes nothing", () => {
    const root = copyFixture();
    const bad: unknown[] = [
      null, [], {}, { rev: 0 }, { rev: "0", decision: accept("h12-green", 12) }, { rev: -1, decision: accept("h12-green", 12) },
      { rev: 0, decision: accept("h12-green", 12), courseApproved: true },
      { rev: 0, decisions: [accept("h12-green", 12)] },
      patch(0, accept("nope", 1)), patch(0, accept("h12-green", 99)),
      patch(0, { ...accept("h12-green", 12), action: "choose", candidateId: "ghost" }),
      patch(0, { ...accept("h07-green", 7), action: "redraw", geometry: { type: "Polygon", coordinates: [] } }),
      patch(0, { ...accept("h07-green", 7), action: "redraw", geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]] } }),
      { rev: 0, courseApproved: true },
    ];
    for (const b of bad) expect(saveOverrides(root, K1, b, at), JSON.stringify(b)).toMatchObject({ ok: false, status: 400 });
    expect(fs.existsSync(path.join(root, "overrides"))).toBe(false);
  });
  it("saves imageYear on a redraw (year in aerialAlt), rejects any other year with 400, omits it when absent", () => {
    const root = copyFixture();
    const red = { ...accept("h12-green", 12), action: "redraw", geometry: poly(-121.95, 36.567) };
    for (const bad of [2023, 1999, "2021"]) {
      expect(saveOverrides(root, K1, patch(0, { ...red, imageYear: bad }), at), String(bad)).toMatchObject({ ok: false, status: 400 });
    }
    expect(fs.existsSync(path.join(root, "overrides"))).toBe(false);
    expect(saveOverrides(root, K1, patch(0, { ...red, imageYear: 2021 }), at).ok).toBe(true);
    expect(read(root).decisions[0].imageYear).toBe(2021);
    expect(saveOverrides(root, K1, patch(1, red), at).ok).toBe(true);
    expect("imageYear" in read(root).decisions[0]).toBe(false);
  });
  it("accepts choose and redraw, then approval once nothing is open", () => {
    const root = copyFixture();
    saveOverrides(root, K1, patch(0, { ...accept("h07-green", 7), action: "choose", candidateId: "osm" }), at);
    saveOverrides(root, K1, patch(1, { ...accept("h12-green", 12), action: "redraw", geometry: poly(-121.95, 36.567) }), at);
    saveOverrides(root, K1, patch(2, accept("h03-flag-TEE_OFF_HOLE", 3)), at);
    const r = saveOverrides(root, K1, { rev: 3, courseApproved: true }, at);
    expect(r.ok && r.doc.approvedAt).toBe(at);
    const again = saveOverrides(root, K1, { rev: 4, courseApproved: true }, "2026-11-21T00:00:00.000Z");
    expect(again.ok && again.doc.approvedAt).toBe(at);
    const loaded = loadCourse(root, K1);
    expect(loaded.ok && loaded.payload.overrides?.courseApproved).toBe(true);
  });
  it("refuses a bad key", () => {
    expect(saveOverrides(copyFixture(), "../evil", patch(0, accept("x", 1)), at)).toMatchObject({ ok: false, status: 400 });
  });
});

describe("decisions are never lost (regenerated pack)", () => {
  const file = (root: string) => path.join(root, "overrides", `${K1}.json`);
  const read = (root: string) => JSON.parse(fs.readFileSync(file(root), "utf8"));
  const patch = (rev: number, d: unknown) => ({ rev, decision: d });
  it("keeps a stored redraw whose imageYear the regenerated pack no longer lists: on load and across a save; a NEW unlisted year is still 400", () => {
    const root = copyFixture();
    const red = { ...accept("h12-green", 12), action: "redraw", geometry: poly(-121.95, 36.567), imageYear: 2021 };
    expect(saveOverrides(root, K1, patch(0, red), at).ok).toBe(true);
    const stored = read(root).decisions[0];
    const rv = path.join(root, "runs", K1, "review", "review.json");
    const pack = JSON.parse(fs.readFileSync(rv, "utf8"));
    pack.layers.aerialAlt = [];
    fs.writeFileSync(rv, JSON.stringify(pack));
    const loaded = loadCourse(root, K1);
    expect(loaded.ok && loaded.payload.overrides?.decisions).toEqual([stored]);
    expect(loaded.ok && loaded.payload.overrides?.orphaned).toEqual([]);
    expect(saveOverrides(root, K1, patch(1, accept("h03-flag-TEE_OFF_HOLE", 3)), at).ok).toBe(true);
    const after = read(root);
    expect(after.decisions.find((d: { itemId: string }) => d.itemId === "h12-green")).toEqual(stored);
    expect(after.orphaned).toEqual([]);
    expect(saveOverrides(root, K1, patch(2, { ...red, itemId: "h07-green", hole: 7 }), at)).toMatchObject({ ok: false, status: 400 });
  });
  it("keeps a decision whose candidate vanished, as orphaned, across TWO saves", () => {
    const root = copyFixture();
    saveOverrides(root, K1, { rev: 0, decision: { ...accept("h07-green", 7), action: "choose", candidateId: "osm", note: "looks right" } }, at);
    const rv = path.join(root, "runs", K1, "review", "review.json");
    const d = JSON.parse(fs.readFileSync(rv, "utf8"));
    d.items[0].candidates = d.items[0].candidates.filter((c: { id: string }) => c.id !== "osm");
    d.items = d.items.filter((i: { id: string }) => i.id !== "h12-green");
    fs.writeFileSync(rv, JSON.stringify(d));
    const loaded = loadCourse(root, K1);
    expect(loaded.ok && loaded.payload.overrides?.orphaned).toHaveLength(1);
    expect(loaded.ok && loaded.payload.overrides?.decisions).toEqual([]);
    expect(saveOverrides(root, K1, { rev: 1, decision: accept("h03-flag-TEE_OFF_HOLE", 3) }, at).ok).toBe(true);
    expect(saveOverrides(root, K1, { rev: 2, decision: acceptG("h07-green", 7) }, at).ok).toBe(true);
    const saved = JSON.parse(fs.readFileSync(file(root), "utf8"));
    expect(saved.orphaned).toHaveLength(1);
    expect(saved.orphaned[0]).toMatchObject({ itemId: "h07-green", action: "choose", candidateId: "osm", note: "looks right", reason: expect.stringContaining("candidate") });
    expect(saved.decisions.map((x: { itemId: string }) => x.itemId).sort()).toEqual(["h03-flag-TEE_OFF_HOLE", "h07-green"]);
  });
});

describe("an unreadable override file is not empty", () => {
  const cases: Array<[string, (root: string) => void]> = [
    ["bad JSON", (r) => fs.writeFileSync(path.join(r, "overrides", `${K1}.json`), "{not json")],
    ["wrong schema", (r) => fs.writeFileSync(path.join(r, "overrides", `${K1}.json`), JSON.stringify({ schema: 9 }))],
    ["wrong courseKey", (r) => fs.writeFileSync(path.join(r, "overrides", `${K1}.json`), JSON.stringify({ schema: 1, courseKey: K2, rev: 0, decisions: [], orphaned: [], courseApproved: false }))],
  ];
  for (const [name, corrupt] of cases) {
    it(`${name}: GET reports it, PUT gives 409, file unchanged`, () => {
      const root = copyFixture();
      fs.mkdirSync(path.join(root, "overrides"));
      corrupt(root);
      const f = path.join(root, "overrides", `${K1}.json`);
      const before = fs.readFileSync(f, "utf8");
      const loaded = loadCourse(root, K1);
      expect(loaded.ok && loaded.payload.overridesError).toEqual(expect.any(String));
      expect(loaded.ok && loaded.payload.overrides).toBeNull();
      expect(saveOverrides(root, K1, { rev: 0, decision: accept("h12-green", 12) }, at)).toMatchObject({ ok: false, status: 409 });
      expect(fs.readFileSync(f, "utf8")).toBe(before);
      expect(fs.existsSync(path.join(root, "overrides", "history"))).toBe(false);
    });
  }
});

describe("limits", () => {
  it("allows at most 400 decisions", () => {
    const root = copyFixture();
    const rv = path.join(root, "runs", K1, "review", "review.json");
    const d = JSON.parse(fs.readFileSync(rv, "utf8"));
    d.items = Array.from({ length: 401 }, (_, i) => ({ id: `i${i}`, hole: 1, kind: "flag", codes: [], tier: "MINOR", candidates: [] }));
    fs.writeFileSync(rv, JSON.stringify(d));
    let last: unknown;
    for (let i = 0; i < 401; i++) last = saveOverrides(root, K1, { rev: i, decision: accept(`i${i}`, 1) }, at);
    expect(last).toMatchObject({ ok: false, status: 400 });
  });
});

describe("symlinks are refused", () => {
  it("a symlinked runs/<key> folder", () => {
    const root = copyFixture();
    const target = path.join(root, "elsewhere");
    fs.renameSync(path.join(root, "runs", K1), target);
    fs.symlinkSync(target, path.join(root, "runs", K1));
    expect(loadCourse(root, K1)).toMatchObject({ ok: false, status: 403 });
    expect(saveOverrides(root, K1, { rev: 0, decision: accept("h12-green", 12) }, at)).toMatchObject({ ok: false, status: 403 });
    expect(readLayerFile(root, K1, "aerial")).toMatchObject({ ok: false });
  });
  it("a symlinked review/ folder", () => {
    const root = copyFixture();
    const rd = path.join(root, "runs", K1, "review");
    const target = path.join(root, "elsewhere");
    fs.renameSync(rd, target);
    fs.symlinkSync(target, rd);
    expect(loadCourse(root, K1)).toMatchObject({ ok: false, status: 403 });
  });
  it("a symlinked overrides/ folder, override file or history folder", () => {
    for (const what of ["dir", "file", "history"]) {
      const root = copyFixture();
      const out = path.join(root, "outside"); fs.mkdirSync(out);
      if (what === "dir") fs.symlinkSync(out, path.join(root, "overrides"));
      else {
        fs.mkdirSync(path.join(root, "overrides"));
        if (what === "file") { fs.writeFileSync(path.join(out, "x.json"), "{}"); fs.symlinkSync(path.join(out, "x.json"), path.join(root, "overrides", `${K1}.json`)); }
        else {
          fs.writeFileSync(path.join(root, "overrides", `${K1}.json`), JSON.stringify({ schema: 1, courseKey: K1, rev: 0, decisions: [], orphaned: [], courseApproved: false, approvedAt: null, updatedAt: null }));
          fs.symlinkSync(out, path.join(root, "overrides", "history"));
        }
      }
      const r = saveOverrides(root, K1, { rev: 0, decision: accept("h12-green", 12) }, at);
      expect(r, what).toMatchObject({ ok: false });
      expect(fs.readdirSync(out).filter((n) => n !== "x.json"), what).toEqual([]);
    }
  });
});

describe("readLayerFile: alt years", () => {
  it("serves a listed alt year, refuses an unlisted one", () => {
    expect(readLayerFile(FIXTURE_ROOT, K1, "aerial_2021")).toMatchObject({ ok: true, contentType: "image/jpeg" });
    expect(readLayerFile(FIXTURE_ROOT, K1, "aerial_2019")).toMatchObject({ ok: false, status: 404 });
    expect(readLayerFile(FIXTURE_ROOT, K2, "aerial_2021")).toMatchObject({ ok: false, status: 404 });
  });
  it("refuses an alt image that is a symlink out of review/", () => {
    const root = copyFixture();
    const link = path.join(root, "runs", K1, "review", "aerial_2021.jpg");
    const outside = path.join(root, "secret.jpg"); fs.writeFileSync(outside, "s");
    fs.renameSync(link, path.join(root, "moved.jpg"));
    fs.symlinkSync(outside, link);
    expect(readLayerFile(root, K1, "aerial_2021")).toMatchObject({ ok: false, status: 404 });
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

describe("contract rules at the server (C1, C2, C3, C5)", () => {
  const file = (root: string) => path.join(root, "overrides", `${K1}.json`);
  const read = (root: string) => JSON.parse(fs.readFileSync(file(root), "utf8"));
  const patch = (rev: number, d: unknown) => ({ rev, decision: d });
  const setPack = (root: string, edit: (p: { items: Array<Record<string, unknown>> }) => void) => {
    const rv = path.join(root, "runs", K1, "review", "review.json");
    const pack = JSON.parse(fs.readFileSync(rv, "utf8"));
    edit(pack);
    fs.writeFileSync(rv, JSON.stringify(pack));
  };
  it("C1: accept on a green item without a valid candidateId is 400; with one of its candidates it saves", () => {
    const root = copyFixture();
    expect(saveOverrides(root, K1, patch(0, accept("h12-green", 12)), at)).toMatchObject({ ok: false, status: 400 });
    expect(saveOverrides(root, K1, patch(0, { ...accept("h12-green", 12), candidateId: "ghost" }), at)).toMatchObject({ ok: false, status: 400 });
    expect(saveOverrides(root, K1, patch(0, acceptG("h12-green", 12)), at).ok).toBe(true);
    expect(read(root).decisions[0].candidateId).toBe("model");
  });
  it("C2: redraw on a flag item is 400", () => {
    const root = copyFixture();
    const bad = { ...accept("h03-flag-TEE_OFF_HOLE", 3), action: "redraw", geometry: poly(-121.95, 36.567) };
    expect(saveOverrides(root, K1, patch(0, bad), at)).toMatchObject({ ok: false, status: 400 });
  });
  it("C3: a decision on an undecidable item is 400", () => {
    const root = copyFixture();
    setPack(root, (p) => { p.items.find((i) => i.id === "h03-flag-TEE_OFF_HOLE")!.decidable = false; });
    expect(saveOverrides(root, K1, patch(0, accept("h03-flag-TEE_OFF_HOLE", 3)), at)).toMatchObject({ ok: false, status: 400 });
    expect(fs.existsSync(path.join(root, "overrides"))).toBe(false);
  });
  it("C3: approval does not wait for an undecidable item", () => {
    const root = copyFixture();
    setPack(root, (p) => { p.items.find((i) => i.id === "h03-flag-TEE_OFF_HOLE")!.decidable = false; });
    saveOverrides(root, K1, patch(0, acceptG("h07-green", 7)), at);
    saveOverrides(root, K1, patch(1, acceptG("h12-green", 12)), at);
    expect(saveOverrides(root, K1, { rev: 2, courseApproved: true }, at).ok).toBe(true);
  });
  it("C5: stored stale decisions survive load and a later save untouched, and show as open", () => {
    const root = copyFixture();
    fs.mkdirSync(path.join(root, "overrides"), { recursive: true });
    const stale = [
      { ...accept("h12-green", 12) }, // old green accept, no candidate
      { ...accept("h03-flag-TEE_OFF_HOLE", 3), action: "redraw", geometry: poly(-121.95, 36.567) }, // redraw on a flag
    ];
    fs.writeFileSync(file(root), JSON.stringify({ schema: 1, courseKey: K1, rev: 1, updatedAt: at, decisions: stale, orphaned: [], courseApproved: false, approvedAt: null }));
    const loaded = loadCourse(root, K1);
    expect(loaded.ok && loaded.payload.overrides?.decisions).toHaveLength(2);
    expect(loaded.ok && loaded.payload.overrides?.orphaned).toEqual([]);
    expect(listQueue(root).find((r) => r.key === K1)).toMatchObject({ openItems: 3 });
    expect(saveOverrides(root, K1, patch(1, acceptG("h07-green", 7)), at).ok).toBe(true);
    expect(read(root).decisions).toHaveLength(3);
    expect(read(root).decisions.slice(0, 2)).toEqual(stale.map((d) => ({ ...d, candidateId: null, geometry: d.geometry ?? null })));
  });
});
