import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { listRuns, loadBoard, loadHole, loadLogTail, resetPipelineCaches, type ServerOpts } from "../server";
import { K1, K2, K3, V1, V2, V3, LONG1, T0, T1, T2, makeRun, tempRoot, runFileJson, ledgerRow, marker, timingJson } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
let clock = NOW;
const opts = (over: Partial<ServerOpts> = {}): ServerOpts => ({ hostname: "test-host", isAlive: () => true, now: () => clock, env: {}, ...over });
let root: string;
beforeEach(() => {
  resetPipelineCaches();
  clock = NOW;
  root = tempRoot();
});

afterEach(() => vi.restoreAllMocks());

describe("listRuns", () => {
  it("lists run folders at depth 1 and 2, with or without a ledger", () => {
    makeRun(root, "a", { run: runFileJson() });
    makeRun(root, "grp/b", { ledger: [ledgerRow(K1)] });
    makeRun(root, "empty", {});
    const list = listRuns(root, opts());
    expect(list.map((r) => r.id).sort()).toEqual(["a", "grp/b"]);
    expect(list.find((r) => r.id === "a")).toMatchObject({ hasRunFile: true, hasLedger: false, startedAt: T1, live: true });
    expect(list.find((r) => r.id === "grp/b")).toMatchObject({ hasRunFile: false, hasLedger: true, startedAt: null, live: false });
    expect(list[0].changedAt).toEqual(expect.any(String));
  });
  it("does not look inside a run folder, dot folders or symlinks", () => {
    makeRun(root, "a", { run: runFileJson() });
    makeRun(root, "a/inner", { run: runFileJson() });
    makeRun(root, ".hidden", { run: runFileJson() });
    const outside = tempRoot();
    makeRun(outside, "real", { run: runFileJson() });
    fs.symlinkSync(path.join(outside, "real"), path.join(root, "linked"));
    expect(listRuns(root, opts()).map((r) => r.id)).toEqual(["a"]);
  });
  it("a folder whose state is a symlink to another run's state is not listed, and its board is 404", () => {
    makeRun(root, "real", { run: runFileJson(), ledger: [ledgerRow(K1)] });
    fs.mkdirSync(path.join(root, "copy"));
    fs.symlinkSync(path.join(root, "real", "state"), path.join(root, "copy", "state"));
    expect(listRuns(root, opts()).map((r) => r.id)).toEqual(["real"]);
    expect(loadBoard(root, "copy", opts())).toMatchObject({ ok: false, status: 404 });
  });
  it("a run whose ledger.jsonl is a symlink and has no run.json is not listed", () => {
    makeRun(root, "real", { ledger: [ledgerRow(K1)] });
    fs.mkdirSync(path.join(root, "odd", "state"), { recursive: true });
    fs.symlinkSync(path.join(root, "real", "state", "ledger.jsonl"), path.join(root, "odd", "state", "ledger.jsonl"));
    expect(listRuns(root, opts()).map((r) => r.id)).toEqual(["real"]);
  });
  it("a normal run is still listed", () => {
    makeRun(root, "ok", { run: runFileJson() });
    expect(listRuns(root, opts()).map((r) => r.id)).toEqual(["ok"]);
  });
  it("live runs come first, then the newest change", () => {
    makeRun(root, "old", { ledger: [ledgerRow(K1)] });
    makeRun(root, "live", { run: runFileJson({ host: "test-host", pid: 1 }) });
    makeRun(root, "new", { ledger: [ledgerRow(K1)] });
    fs.utimesSync(path.join(root, "old", "state", "ledger.jsonl"), 1000, 1000);
    expect(listRuns(root, opts({ isAlive: (pid) => pid === 1 })).map((r) => r.id)).toEqual(["live", "new", "old"]);
  });
  it("a run on another host is not live", () => {
    makeRun(root, "a", { run: runFileJson({ host: "other" }) });
    expect(listRuns(root, opts())[0].live).toBe(false);
  });
  it("caches for 5 seconds", () => {
    makeRun(root, "a", { run: runFileJson() });
    expect(listRuns(root, opts())).toHaveLength(1);
    makeRun(root, "b", { run: runFileJson() });
    expect(listRuns(root, opts())).toHaveLength(1);
    clock += 6000;
    expect(listRuns(root, opts())).toHaveLength(2);
  });
  it("an unreadable root gives an empty list", () => {
    expect(listRuns(path.join(root, "nope"), opts())).toEqual([]);
  });
});

describe("loadBoard", () => {
  it("404 for an id that was not listed", () => {
    makeRun(root, "a", { run: runFileJson() });
    expect(loadBoard(root, "zzz", opts())).toMatchObject({ ok: false, status: 404 });
    expect(loadBoard(root, "../a", opts())).toMatchObject({ ok: false, status: 404 });
  });
  it("a run with run.json and no ledger yet shows Pending and Current", () => {
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K1, K2] }), markers: { [K1]: marker(K1) },
      timing: { [K1]: timingJson(K1, { seed: T2 }) }, holes: { [K1]: ["01.json", "02.json"] },
    });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.completed).toEqual([]);
    expect(r.board.pending?.map((p) => p.key)).toEqual([K2]);
    expect(r.board.current[0]).toMatchObject({ key: K1, name: "Some Golf Links", stalled: false });
    expect(r.board.current[0].stages.map((s) => `${s.name}:${s.state}`)).toEqual(["seed:done", "generate:running", "osmfill:waiting", "cutout:off"]);
    expect(r.board.current[0].holes).toEqual({ expected: 18, done: [1, 2], kept: [], lastHole: 2, lastKeptHole: null });
    expect(r.board.run).toMatchObject({ id: "a", hasRunFile: true, workers: 2, gitCommit: "61dd85a", pass: null, live: true });
  });
  it("hole files older than the attempt are kept", () => {
    makeRun(root, "a", { run: runFileJson({ toRun: [K1] }), markers: { [K1]: marker(K1) }, holes: { [K1]: ["01.json", "02.json"] } });
    const old = path.join(root, "a", "runs", K1, "holes", "01.json");
    fs.utimesSync(old, Date.parse(T0) / 1000, Date.parse(T0) / 1000);
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.current[0].holes).toMatchObject({ done: [2], kept: [1] });
  });
  it("runs/input_cache never becomes a course", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)], files: { "runs/input_cache/x.json": "{}" } });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.completed.map((c) => c.key)).toEqual([K1]);
  });
  it("a run without a run file: completed only, pending null", () => {
    makeRun(root, "a", { ledger: [ledgerRow(K1), ledgerRow(K2, { status: "failed" })] });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.pending).toBeNull();
    expect(r.board.run.hasRunFile).toBe(false);
    expect(r.board.completed).toHaveLength(2);
  });
  it("a marker with a dead driver is stalled", () => {
    makeRun(root, "a", { run: runFileJson({ toRun: [K1] }), markers: { [K1]: marker(K1) } });
    const r = loadBoard(root, "a", opts({ isAlive: () => false }));
    if (!r.ok) throw new Error(r.error);
    expect(r.board.current[0].stalled).toBe(true);
  });
  it("skips a broken last ledger line and refreshes when the file grows", () => {
    const dir = makeRun(root, "a", { run: runFileJson(), ledgerText: JSON.stringify(ledgerRow(K1)) + "\n" + '{"key":"half' });
    const get = (): string[] => {
      const r = loadBoard(root, "a", opts());
      if (!r.ok) throw new Error(r.error);
      return r.board.completed.map((c) => c.key).sort();
    };
    expect(get()).toEqual([K1]);
    fs.writeFileSync(path.join(dir, "state", "ledger.jsonl"), JSON.stringify(ledgerRow(K1)) + "\n" + JSON.stringify(ledgerRow(K2)) + "\n");
    expect(get()).toEqual([K1, K2].sort());
  });
  it("takes state from the work list and flags a changed one; names are cached", () => {
    const wl = path.join(root, "worklist.csv");
    fs.writeFileSync(wl, `golfapi_id,key,state\n${V1},${K1},AZ\n`);
    const sha = "0".repeat(64);
    makeRun(root, "a", {
      run: runFileJson({ worklist: { path: wl, sha256: sha, rows: 1 } }), ledger: [ledgerRow(K1)],
      timing: { [K1]: timingJson(K1, { seed: T2 }) },
    });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.completed[0]).toMatchObject({ state: "AZ", name: "Some Golf Links" });
    expect(r.board.run.worklistChanged).toBe(true);
    fs.unlinkSync(path.join(root, "a", "runs", K1, "timing.json"));
    const again = loadBoard(root, "a", opts());
    if (!again.ok) throw new Error(again.error);
    expect(again.board.completed[0].name).toBe("Some Golf Links");
  });
  it("an unreadable work list counts as changed", () => {
    makeRun(root, "a", { run: runFileJson({ worklist: { path: path.join(root, "gone.csv"), sha256: "x", rows: 1 } }) });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.run.worklistChanged).toBe(true);
  });
  it("reviewLinkable only for the folder named by LOCAL_REVIEW_RUN_ROOT", () => {
    makeRun(root, "a", { run: runFileJson() });
    makeRun(root, "b", { run: runFileJson() });
    const get = (id: string): boolean => {
      const r = loadBoard(root, id, opts({ env: { LOCAL_REVIEW_RUN_ROOT: path.join(root, "a") } }));
      if (!r.ok) throw new Error(r.error);
      return r.board.run.reviewLinkable;
    };
    expect(get("a")).toBe(true);
    expect(get("b")).toBe(false);
  });
  it("no vendor id in the result", () => {
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K1, K2] }), ledger: [ledgerRow(K3, { golfapiId: V3 })], markers: { [K1]: marker(K1) },
      timing: { [K1]: timingJson(K1, { seed: T2 }) },
    });
    const r = loadBoard(root, "a", opts());
    expect(JSON.stringify(r)).not.toMatch(/FAKE-/);
    expect(JSON.stringify(listRuns(root, opts()))).not.toMatch(/FAKE-/);
  });
});


describe("loadBoard hardening", () => {
  const board = (id = "a", o: Partial<ServerOpts> = {}) => {
    const r = loadBoard(root, id, opts(o));
    if (!r.ok) throw new Error(r.error);
    return r.board;
  };
  it("an odd key in run.json still gives a board", () => {
    makeRun(root, "a", { run: runFileJson({ toRun: [K1, "../x", K1], skipped: [{ key: "bad key", reason: "r" }] }) });
    expect(board().pending?.map((p) => p.key)).toEqual([K1]);
  });
  it("hides a vendor id inside failureClass, skip reason and last prior failure", () => {
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K2], skipped: [{ key: K3, reason: `bad ${V1}` }] }),
      ledger: [ledgerRow(K1, { failureClass: `boom ${V1}` }), ledgerRow(K2, { started: T0, ended: T0, status: "failed", failureClass: `x ${V1} y`, golfapiId: V2 })],
    });
    const b = board();
    expect(JSON.stringify(b)).not.toMatch(/FAKE-/);
    expect(b.completed.find((c) => c.key === K1)?.failureClass).toBe("boom <id hidden>");
    expect(b.completed.find((c) => c.key === K3)?.failureClass).toBe("bad <id hidden>");
    expect(b.pending?.[0].lastPriorFailureClass).toBe("x <id hidden> y");
  });
  it("reads a work list only inside the runs root", () => {
    const outside = tempRoot();
    const wl = path.join(outside, "w.csv");
    fs.writeFileSync(wl, `golfapi_id,key,state\n${V1},${K1},AZ\n`);
    makeRun(root, "a", { run: runFileJson({ worklist: { path: wl, sha256: "x", rows: 1 } }), ledger: [ledgerRow(K1)] });
    const inner = path.join(root, "w2.csv");
    fs.writeFileSync(inner, `golfapi_id,key,state\n${V1},${K1},AZ\n`);
    makeRun(root, "b", { run: runFileJson({ worklist: { path: inner, sha256: "x", rows: 1 } }), ledger: [ledgerRow(K1)] });
    const b = board();
    expect(b.run.worklistChanged).toBe(true);
    expect(b.completed[0].state).toBeNull();
    expect(board("b").completed[0].state).toBe("AZ");
  });
  it("a pid that is not a positive integer is never alive", () => {
    const seen: number[] = [];
    makeRun(root, "a", { run: runFileJson({ pid: 0 }) });
    makeRun(root, "b", { run: runFileJson({ pid: 1.5 }) });
    const o = opts({ isAlive: (pid) => (seen.push(pid), true) });
    expect(listRuns(root, o).map((r) => r.live)).toEqual([false, false]);
    expect(seen).toEqual([]);
  });
  it("looks a missing name up once per ledger change, never for rows-less pending keys", () => {
    makeRun(root, "a", { run: runFileJson({ toRun: [K1, K2] }), ledger: [ledgerRow(K2)] });
    // the first fs touch of a timing.json lookup is its lstat, even when the file is absent
    const timingReads = () => spy.mock.calls.filter((c) => String(c[0]).endsWith("timing.json")).length;
    const spy = vi.spyOn(fs, "lstatSync");
    board();
    expect(timingReads()).toBe(1);
    board();
    board();
    expect(timingReads()).toBe(1);
    clock += 120_000;
    board();
    expect(timingReads()).toBe(1);
    fs.appendFileSync(path.join(root, "a", "state", "ledger.jsonl"), JSON.stringify(ledgerRow(K2, { attempt: 2 })) + "\n");
    board();
    expect(timingReads()).toBe(2);
  });
});

describe("loadLogTail", () => {
  const log = (extra = "") => `start ${V1} and --golfapi-course-id ${V1}\nother ${V2}\n${extra}`;
  it("redacts every known vendor id (ledger and work list)", () => {
    const wl = path.join(root, "w.csv");
    fs.writeFileSync(wl, `golfapi_id,key\n${V2},${K2}\n`);
    makeRun(root, "a", {
      run: runFileJson({ worklist: { path: wl, sha256: "x", rows: 1 } }), ledger: [ledgerRow(K1, { attempt: 2 })],
      logs: { [`${K1}.attempt2.log`]: log() },
    });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log).toMatchObject({ key: K1, attempt: 2, note: null });
    expect(r.log.tail).toContain("<id hidden>");
    expect(JSON.stringify(r)).not.toMatch(/FAKE-/);
  });
  it("uses the marker's attempt while the course runs", () => {
    makeRun(root, "a", {
      run: runFileJson(), ledger: [ledgerRow(K1, { attempt: 1, status: "failed" })], markers: { [K1]: marker(K1, { attempt: 2 }) },
      logs: { [`${K1}.attempt1.log`]: "one", [`${K1}.attempt2.log`]: `two ${V1}` },
    });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log.attempt).toBe(2);
    expect(r.log.tail).toBe("two <id hidden>");
  });
  it("withholds the log when this key's id is unknown (fail closed)", () => {
    makeRun(root, "a", {
      run: runFileJson(), ledger: [ledgerRow(K2, { golfapiId: V2 }), { key: K1, status: "ok", attempt: 1 }],
      logs: { [`${K1}.attempt1.log`]: log() },
    });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log.tail).toBeNull();
    expect(r.log.note).toMatch(/withheld/);
    expect(JSON.stringify(r)).not.toMatch(/FAKE-/);
  });
  it("hides the long id from timing.json even when it differs from the ledger id", () => {
    makeRun(root, "a", {
      run: runFileJson(), ledger: [ledgerRow(K1)], timing: { [K1]: timingJson(K1, { seed: T2 }) },
      logs: { [`${K1}.attempt1.log`]: `seed ${LONG1} and ${V1}` },
    });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log.tail).toBe("seed <id hidden> and <id hidden>");
  });
  it("missing log gives 'no log yet'", () => {
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)] });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log).toMatchObject({ tail: null, note: "no log yet" });
  });
  it("a key with no row and no marker has no log; unknown run is 404; bad key 400", () => {
    makeRun(root, "a", { run: runFileJson() });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log).toMatchObject({ attempt: 0, tail: null, note: "no log yet" });
    expect(loadLogTail(root, "zz", K1, opts())).toMatchObject({ ok: false, status: 404 });
    expect(loadLogTail(root, "a", "../x", opts())).toMatchObject({ ok: false, status: 400 });
  });
  it("only the last 12 KB, starting at a line start", () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line ${i} ${V1}`).join("\n") + "\n";
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)], logs: { [`${K1}.attempt1.log`]: big } });
    const r = loadLogTail(root, "a", K1, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.log.tail!.length).toBeLessThanOrEqual(12_000);
    expect(r.log.tail!.startsWith("line ")).toBe(true);
    expect(r.log.tail).not.toMatch(/FAKE/);
  });
});

describe("loadHole", () => {
  const holeJson = { hole: 7, classes: { green: [[[[37.4, -122.4], [37.4, -122.39], [37.41, -122.39]]]] }, secretThing: "x", imagery: [{ kind: "naip" }] };
  const mk = (files: Record<string, string> = { [`runs/${K1}/holes/05.json`]: JSON.stringify(holeJson) }) => makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)], files });
  it("returns the hole with the requested number and the file's write time", () => {
    const dir = mk();
    const file = path.join(dir, "runs", K1, "holes", "05.json");
    const when = new Date("2026-12-10T22:00:00.000Z");
    fs.utimesSync(file, when, when);
    const r = loadHole(root, "a", K1, 5, opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.hole).toMatchObject({ key: K1, hole: 5, writtenAt: when.toISOString(), classCounts: { green: 1 } });
    expect(JSON.stringify(r)).not.toMatch(/secretThing|imagery|FAKE-/);
  });
  it("404 hole not ready for a missing file, bad JSON, truncated JSON, wrong shape and a folder", () => {
    mk({ [`runs/${K1}/holes/02.json`]: '{"classes": {"green": [[[[37.4, ', [`runs/${K1}/holes/03.json`]: "[1,2]", [`runs/${K1}/holes/04.json`]: "not json", [`runs/${K1}/holes/06.json/x`]: "{}" });
    for (const n of [1, 2, 3, 4, 6]) expect(loadHole(root, "a", K1, n, opts()), String(n)).toEqual({ ok: false, status: 404, error: "hole not ready" });
  });
  it("404 for a symlinked hole file", () => {
    const dir = mk();
    const target = path.join(dir, "elsewhere.json");
    fs.writeFileSync(target, JSON.stringify(holeJson));
    fs.symlinkSync(target, path.join(dir, "runs", K1, "holes", "09.json"));
    expect(loadHole(root, "a", K1, 9, opts())).toEqual({ ok: false, status: 404, error: "hole not ready" });
  });
  it("404 for an unlisted run, 400 for a bad hole number, key or run id", () => {
    mk();
    expect(loadHole(root, "zz", K1, 5, opts())).toMatchObject({ ok: false, status: 404 });
    for (const n of [0, 100, 1.5, Number.NaN, -3]) expect(loadHole(root, "a", K1, n, opts()), String(n)).toMatchObject({ ok: false, status: 400 });
    expect(loadHole(root, "a", "../x", 5, opts())).toMatchObject({ ok: false, status: 400 });
    expect(loadHole(root, "../x", K1, 5, opts())).toMatchObject({ ok: false, status: 404 });
  });
});
