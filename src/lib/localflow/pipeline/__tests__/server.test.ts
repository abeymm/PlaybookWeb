import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { listRuns, loadBoard, loadCourseDetail, loadFinal, loadHole, loadLogTail, loadMerged, resetPipelineCaches, type ServerOpts } from "../server";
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
  it("a running upload-only marker gives a board card with no running step; a normal marker still does", () => {
    const base = { run: runFileJson({ toRun: [K1, K2], stagesArg: "seed,generate" }), ledger: [ledgerRow(K1, { status: "failed", failureClass: "push-failed" })], timing: { [K1]: timingJson(K1, { seed: T0, generate: T0 }) } };
    makeRun(root, "up", { ...base, markers: { [K1]: marker(K1, { attempt: 2, started: T2, pid: null, uploadOnly: true }) } });
    makeRun(root, "norm", { ...base, markers: { [K1]: marker(K1, { attempt: 2, started: T2 }) } });
    const states = (id: string) => {
      const r = loadBoard(root, id, opts());
      if (!r.ok) throw new Error(r.error);
      return r.board.current[0].stages.map((s) => s.state);
    };
    expect(states("up")).not.toContain("running");
    expect(states("up")).toContain("kept");
    expect(states("norm")).toContain("running");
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

describe("loadMerged", () => {
  const sq = (lat: number, lng: number): number[][] => [[lat, lng], [lat, lng + 0.001], [lat + 0.001, lng + 0.001], [lat + 0.001, lng]];
  const mergedJson = {
    courseKey: "x", holes: { "1": {} }, secretThing: "x", imagery: [{ kind: "naip" }],
    merged: { green: [[sq(37.0, -122.0)]] }, counts: { green: { raw: 3, merged: 1 } },
  };
  const REL = `runs/${K1}/course_nosam.json`;
  const mk = (files: Record<string, string> = { [REL]: JSON.stringify(mergedJson) }, over: Parameters<typeof makeRun>[2] = {}) =>
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)], files, ...over });
  const setTime = (file: string, iso: string) => fs.utimesSync(file, new Date(iso), new Date(iso));
  const ok = (r: ReturnType<typeof loadMerged>) => {
    if (!r.ok) throw new Error(r.error);
    return r.merged;
  };

  it("returns picked fields, the file's write time and the counts", () => {
    const dir = mk();
    setTime(path.join(dir, REL), "2026-12-10T23:30:00.000Z");
    const m = ok(loadMerged(root, "a", K1, opts()));
    expect(m).toMatchObject({ key: K1, writtenAt: "2026-12-10T23:30:00.000Z", counts: { green: { raw: 3, merged: 1 } } });
    expect(m.polygons).toHaveLength(1);
    expect(JSON.stringify(m)).not.toMatch(/secretThing|imagery|courseKey|FAKE-/);
  });
  it("404 merged shapes not ready for a missing file, bad JSON, wrong shape, a folder and a link", () => {
    const dir = mk({ [`runs/${K2}/course_nosam.json`]: "not json", [`runs/${K3}/course_nosam.json`]: "[1]" });
    const nr = { ok: false, status: 404, error: "merged shapes not ready" };
    for (const k of [K1, K2, K3]) expect(loadMerged(root, "a", k, opts()), k).toEqual(nr);
    const key4 = "44444444-4444-4444-8444-444444444444";
    fs.mkdirSync(path.join(dir, "runs", key4, "course_nosam.json"), { recursive: true });
    expect(loadMerged(root, "a", key4, opts())).toEqual(nr);
    const target = path.join(dir, "elsewhere.json");
    fs.writeFileSync(target, JSON.stringify(mergedJson));
    fs.mkdirSync(path.join(dir, "runs", K1), { recursive: true });
    fs.symlinkSync(target, path.join(dir, "runs", K1, "course_nosam.json"));
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
  });
  it("400 for a bad key, 404 for an unlisted run", () => {
    mk();
    expect(loadMerged(root, "a", "../x", opts())).toEqual({ ok: false, status: 400, error: "invalid course key" });
    expect(loadMerged(root, "zz", K1, opts())).toEqual({ ok: false, status: 404, error: "no such run" });
    expect(loadMerged(root, "../x", K1, opts())).toMatchObject({ ok: false, status: 404 });
  });
  it("stale is true when the file is older than the newest attempt start, else false", () => {
    const dir = mk();
    const file = path.join(dir, REL);
    setTime(file, "2026-12-10T22:00:00.000Z"); // before T1 (23:10)
    expect(ok(loadMerged(root, "a", K1, opts())).stale).toBe(true);
    setTime(file, "2026-12-10T23:15:00.000Z"); // after T1
    expect(ok(loadMerged(root, "a", K1, opts())).stale).toBe(false);
  });
  it("uses the running marker's start as the newest attempt start", () => {
    const dir = mk(undefined, { markers: { [K1]: marker(K1, { attempt: 2, started: T2 }) } });
    setTime(path.join(dir, REL), "2026-12-10T23:15:00.000Z"); // after T1, before T2
    expect(ok(loadMerged(root, "a", K1, opts())).stale).toBe(true);
  });
  it("stale is false when no attempt start is known", () => {
    const dir = mk(undefined, { ledger: [] });
    setTime(path.join(dir, REL), "2000-01-01T00:00:00.000Z");
    expect(ok(loadMerged(root, "a", K1, opts())).stale).toBe(false);
  });
  it("is served from the cache while mtime and size are unchanged, and re-read after a change", () => {
    const dir = mk();
    const file = path.join(dir, REL);
    const read = vi.spyOn(fs, "readFileSync");
    const reads = () => read.mock.calls.filter((c) => c[0] === file).length;
    ok(loadMerged(root, "a", K1, opts()));
    ok(loadMerged(root, "a", K1, opts()));
    expect(reads()).toBe(1);
    fs.writeFileSync(file, JSON.stringify({ ...mergedJson, merged: { bunker: [[sq(37.0, -122.0)]] } }));
    expect(ok(loadMerged(root, "a", K1, opts())).polygons[0].cls).toBe("bunker");
    expect(reads()).toBe(2);
  });
  it("an unusable file is read once while mtime and size are unchanged, and again after a change; a missing file is not cached", () => {
    const dir = mk({ [REL]: "not json" });
    const file = path.join(dir, REL);
    const read = vi.spyOn(fs, "readFileSync");
    const reads = () => read.mock.calls.filter((c) => c[0] === file).length;
    const nr = { ok: false, status: 404, error: "merged shapes not ready" };
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
    expect(loadCourseDetail(root, "a", K1, opts())).toMatchObject({ ok: true, course: { merge: null } });
    expect(reads()).toBe(1);
    fs.writeFileSync(file, JSON.stringify(mergedJson));
    expect(ok(loadMerged(root, "a", K1, opts())).polygons).toHaveLength(1);
    expect(reads()).toBe(2);
    fs.writeFileSync(file, JSON.stringify({ other: 1 }));
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
    expect(reads()).toBe(3);
    fs.unlinkSync(file);
    expect(loadMerged(root, "a", K1, opts())).toEqual(nr);
    fs.writeFileSync(file, JSON.stringify(mergedJson));
    expect(ok(loadMerged(root, "a", K1, opts())).polygons).toHaveLength(1);
  });
  it("keeps at most 8 files: the oldest is read again", () => {
    const keys = [K1, K2, K3, ...[4, 5, 6, 7, 8, 9].map((d) => `${String(d).repeat(8)}-${String(d).repeat(4)}-${d}${String(d).repeat(3)}-8${String(d).repeat(3)}-${String(d).repeat(12)}`)];
    const dir = mk(Object.fromEntries(keys.map((k) => [`runs/${k}/course_nosam.json`, JSON.stringify(mergedJson)])));
    const read = vi.spyOn(fs, "readFileSync");
    const reads = (k: string) => read.mock.calls.filter((c) => c[0] === path.join(dir, "runs", k, "course_nosam.json")).length;
    for (const k of keys) ok(loadMerged(root, "a", k, opts()));
    for (const k of keys.slice(1)) ok(loadMerged(root, "a", k, opts()));
    expect(keys.slice(1).map(reads)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    ok(loadMerged(root, "a", K1, opts()));
    expect(reads(K1)).toBe(2);
  });
});

describe("loadFinal", () => {
  const sq = (lat: number, lng: number): { lat: number; lng: number }[] => [
    { lat, lng }, { lat, lng: lng + 0.001 }, { lat: lat + 0.001, lng: lng + 0.001 }, { lat: lat + 0.001, lng },
  ];
  const finalJson = [{
    features: [{ osmId: "f1", tags: { golf: "green" }, coordinates: sq(37.0, -122.0), centroid: { lat: 1, lng: 2 } }],
    holes: [{ holeNumber: 1, featureIds: ["f1"] }], generator: { relevance: { limitM: 50, dropped: { tree: 2 }, treesCut: 1, lines: 3 } }, secretThing: "x",
  }];
  const REL = `runs/${K1}/cache/${K1}.json`;
  const mk = (files: Record<string, string> = { [REL]: JSON.stringify(finalJson) }, over: Parameters<typeof makeRun>[2] = {}) =>
    makeRun(root, "a", { run: runFileJson(), ledger: [ledgerRow(K1)], files, ...over });
  const setTime = (file: string, iso: string) => fs.utimesSync(file, new Date(iso), new Date(iso));
  const ok = (r: ReturnType<typeof loadFinal>) => {
    if (!r.ok) throw new Error(r.error);
    return r.final;
  };
  const nr = { ok: false, status: 404, error: "final course not ready" };

  it("returns picked fields, the file's write time, the counts and the cleanup record", () => {
    const dir = mk();
    setTime(path.join(dir, REL), "2026-12-10T23:30:00.000Z");
    const f = ok(loadFinal(root, "a", K1, opts()));
    expect(f).toMatchObject({ key: K1, writtenAt: "2026-12-10T23:30:00.000Z", stale: false, counts: { green: 1 }, unowned: 0, cleanup: { limitM: 50, dropped: { tree: 2 }, treesCut: 1, lines: 3 } });
    expect(f.polygons).toHaveLength(1);
    expect(JSON.stringify(f)).not.toMatch(/secretThing|centroid|f1|FAKE-/);
  });
  it("stale is true when the file is older than the newest attempt start, else false (also on the course page)", () => {
    const dir = mk();
    const file = path.join(dir, REL);
    setTime(file, "2026-12-10T22:00:00.000Z"); // before T1 (23:10)
    expect(ok(loadFinal(root, "a", K1, opts())).stale).toBe(true);
    expect(loadCourseDetail(root, "a", K1, opts())).toMatchObject({ ok: true, course: { final: { stale: true } } });
    setTime(file, "2026-12-10T23:15:00.000Z"); // after T1
    expect(ok(loadFinal(root, "a", K1, opts())).stale).toBe(false);
    expect(loadCourseDetail(root, "a", K1, opts())).toMatchObject({ ok: true, course: { final: { stale: false } } });
  });
  it("two courses polled alternately (merged and final each) are read once each", () => {
    const mergedJson = JSON.stringify({ merged: { green: [[[[37.0, -122.0], [37.0, -121.99], [37.01, -121.99]]]] } });
    const dir = mk(Object.fromEntries([K1, K2].flatMap((k) => [[`runs/${k}/cache/${k}.json`, JSON.stringify(finalJson)], [`runs/${k}/course_nosam.json`, mergedJson]])));
    const read = vi.spyOn(fs, "readFileSync");
    const total = () => read.mock.calls.filter((c) => String(c[0]).startsWith(path.join(dir, "runs"))).length;
    for (let i = 0; i < 3; i++) for (const k of [K1, K2]) { ok(loadFinal(root, "a", k, opts())); expect(loadMerged(root, "a", k, opts()).ok).toBe(true); }
    expect(total()).toBe(4);
  });
  it("404 final course not ready for a missing file, bad JSON, wrong shape, a folder and a link", () => {
    const dir = mk({ [`runs/${K2}/cache/${K2}.json`]: "not json", [`runs/${K3}/cache/${K3}.json`]: "[1]" });
    for (const k of [K1, K2, K3]) expect(loadFinal(root, "a", k, opts()), k).toEqual(nr);
    const key4 = "44444444-4444-4444-8444-444444444444";
    fs.mkdirSync(path.join(dir, "runs", key4, "cache", `${key4}.json`), { recursive: true });
    expect(loadFinal(root, "a", key4, opts())).toEqual(nr);
    const target = path.join(dir, "elsewhere.json");
    fs.writeFileSync(target, JSON.stringify(finalJson));
    fs.mkdirSync(path.join(dir, "runs", K1, "cache"), { recursive: true });
    fs.symlinkSync(target, path.join(dir, "runs", K1, "cache", `${K1}.json`));
    expect(loadFinal(root, "a", K1, opts())).toEqual(nr);
  });
  it("400 for a bad key, 404 for an unlisted run", () => {
    mk();
    expect(loadFinal(root, "a", "../x", opts())).toEqual({ ok: false, status: 400, error: "invalid course key" });
    expect(loadFinal(root, "zz", K1, opts())).toEqual({ ok: false, status: 404, error: "no such run" });
    expect(loadFinal(root, "../x", K1, opts())).toMatchObject({ ok: false, status: 404 });
  });
  it("is served from the cache while mtime and size are unchanged (also for the course page), and re-read after a change", () => {
    const dir = mk();
    const file = path.join(dir, REL);
    const read = vi.spyOn(fs, "readFileSync");
    const reads = () => read.mock.calls.filter((c) => c[0] === file).length;
    ok(loadFinal(root, "a", K1, opts()));
    ok(loadFinal(root, "a", K1, opts()));
    expect(loadCourseDetail(root, "a", K1, opts())).toMatchObject({ ok: true, course: { final: { counts: { green: 1 }, unowned: 0 } } });
    expect(reads()).toBe(1);
    fs.writeFileSync(file, JSON.stringify([{ ...finalJson[0], features: [{ osmId: "f1", tags: { golf: "bunker" }, coordinates: sq(37.0, -122.0) }] }]));
    expect(ok(loadFinal(root, "a", K1, opts())).polygons[0].cls).toBe("bunker");
    expect(reads()).toBe(2);
  });
  it("the course page has final null and no re-read for an unusable file; a missing file is not cached", () => {
    const dir = mk({ [REL]: "not json" });
    const file = path.join(dir, REL);
    const read = vi.spyOn(fs, "readFileSync");
    const reads = () => read.mock.calls.filter((c) => c[0] === file).length;
    expect(loadFinal(root, "a", K1, opts())).toEqual(nr);
    expect(loadFinal(root, "a", K1, opts())).toEqual(nr);
    expect(loadCourseDetail(root, "a", K1, opts())).toMatchObject({ ok: true, course: { final: null } });
    expect(reads()).toBe(1);
    fs.writeFileSync(file, JSON.stringify(finalJson));
    expect(ok(loadFinal(root, "a", K1, opts())).polygons).toHaveLength(1);
    expect(reads()).toBe(2);
    fs.unlinkSync(file);
    expect(loadFinal(root, "a", K1, opts())).toEqual(nr);
    fs.writeFileSync(file, JSON.stringify(finalJson));
    expect(ok(loadFinal(root, "a", K1, opts())).polygons).toHaveLength(1);
  });
  it("the merged and final files are cached side by side, and the whole cache stays bounded at 8 files", () => {
    const keys = [K1, K2, K3, ...[4, 5].map((d) => `${String(d).repeat(8)}-${String(d).repeat(4)}-${d}${String(d).repeat(3)}-8${String(d).repeat(3)}-${String(d).repeat(12)}`)];
    const mergedJson = JSON.stringify({ merged: { green: [[[[37.0, -122.0], [37.0, -121.99], [37.01, -121.99]]]] } });
    const dir = mk(Object.fromEntries(keys.flatMap((k) => [[`runs/${k}/cache/${k}.json`, JSON.stringify(finalJson)], [`runs/${k}/course_nosam.json`, mergedJson]])));
    const read = vi.spyOn(fs, "readFileSync");
    const reads = (rel: string) => read.mock.calls.filter((c) => c[0] === path.join(dir, rel)).length;
    ok(loadFinal(root, "a", K1, opts()));
    expect(loadMerged(root, "a", K1, opts()).ok).toBe(true);
    ok(loadFinal(root, "a", K1, opts()));
    expect(loadMerged(root, "a", K1, opts()).ok).toBe(true);
    expect([reads(REL), reads(`runs/${K1}/course_nosam.json`)]).toEqual([1, 1]);
    for (const k of keys.slice(1)) ok(loadFinal(root, "a", k, opts())); // 5 finals + 1 merged = 6 files, then 3 more merged
    for (const k of keys.slice(1, 4)) expect(loadMerged(root, "a", k, opts()).ok).toBe(true); // 9th distinct file: the oldest (K1 final) goes
    ok(loadFinal(root, "a", K1, opts()));
    expect(reads(REL)).toBe(2);
  });
});

describe("loadCourseDetail", () => {
  const qcJson = {
    verdict: "ACCEPT-minor", counts: { perTier: { MINOR: 1, INFO: 1 } },
    findings: [
      { code: "A", tier: "INFO", hole: "5", evidence: `tee ${V1} and ${LONG1}` },
      { code: "B", tier: "MINOR", hole: null, evidence: "course level" },
    ],
  };
  const mk = (over: Parameters<typeof makeRun>[2] = {}) =>
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K1, K2] }), ledger: [ledgerRow(K1, { status: "failed", failureClass: `boom ${V1}` })],
      timing: { [K1]: timingJson(K1, { seed: T2 }) }, holes: { [K1]: ["01.json", "02.json"] },
      files: { [`runs/${K1}/qc.json`]: JSON.stringify(qcJson) }, logs: { [`${K1}.attempt1.log`]: "x" }, ...over,
    });
  const ok = (r: ReturnType<typeof loadCourseDetail>) => {
    if (!r.ok) throw new Error(r.error);
    return r.course;
  };

  it("assembles a completed course with qc, holes, log flag and name", () => {
    mk();
    const d = ok(loadCourseDetail(root, "a", K1, opts()));
    expect(d).toMatchObject({ lane: "completed", name: "Some Golf Links", attempt: 1, hasLog: true, run: { id: "a", hasRunFile: true } });
    expect(d.holes.expected).toBe(18);
    expect(d.attempts[0]).toMatchObject({ status: "failed", failureClass: "boom <id hidden>", thisStart: true });
    expect(d.qc?.findings.map((f) => f.code)).toEqual(["B", "A"]);
    expect(d.qc?.findings[1]).toMatchObject({ hole: 5, evidence: "tee <id hidden> and <id hidden>" });
  });
  it("merge is null without a readable merged file, else its time, stale flag and counts only", () => {
    const dir = mk();
    expect(ok(loadCourseDetail(root, "a", K1, opts())).merge).toBeNull();
    const file = path.join(dir, "runs", K1, "course_nosam.json");
    const sq = [[37.0, -122.0], [37.0, -121.99], [37.01, -121.99]];
    fs.writeFileSync(file, JSON.stringify({ merged: { green: [[sq]] }, counts: { green: { raw: 4, merged: 1 } }, secretThing: "x" }));
    fs.utimesSync(file, new Date("2026-12-10T22:00:00.000Z"), new Date("2026-12-10T22:00:00.000Z"));
    const d = ok(loadCourseDetail(root, "a", K1, opts()));
    expect(d.merge).toEqual({ writtenAt: "2026-12-10T22:00:00.000Z", stale: true, counts: { green: { raw: 4, merged: 1 } } });
    fs.utimesSync(file, new Date("2026-12-10T23:15:00.000Z"), new Date("2026-12-10T23:15:00.000Z"));
    expect(ok(loadCourseDetail(root, "a", K1, opts())).merge?.stale).toBe(false);
    fs.writeFileSync(file, "not json");
    expect(ok(loadCourseDetail(root, "a", K1, opts())).merge).toBeNull();
  });
  it("no vendor id anywhere in the response", () => {
    mk();
    const text = JSON.stringify(ok(loadCourseDetail(root, "a", K1, opts())));
    for (const id of [V1, LONG1, "FAKE-"]) expect(text).not.toContain(id);
  });
  it("no id in verdict, code, tier, perTier key, status or failureClass, nor other courses' ids in evidence", () => {
    const X = ["ID-1010101", "ID-2020202", "ID-3030303", "ID-4040404", "ID-5050505", "ID-6060606"];
    const leaky = {
      verdict: `REJECT ${X[0]}`, counts: { perTier: { [`T ${X[1]}`]: 1, [`U ${X[5]}`]: 1, FAIL: 2 } },
      findings: [
        { code: `C ${X[2]}`, tier: `T ${X[3]}`, hole: 1, evidence: `other ${V2} and ${V3} and ${LONG1}` },
        { code: "OK_CODE", tier: "INFO", hole: 2, evidence: `own ${V1}` },
      ],
    };
    mk({
      ledger: [
        ledgerRow(K1, { status: `st ${X[4]}`, failureClass: `fc ${V2} ${V1}` }),
        ledgerRow(K2, { golfapiId: V2 }), ledgerRow(K3, { golfapiId: V3 }),
      ],
      files: { [`runs/${K1}/qc.json`]: JSON.stringify(leaky) },
    });
    const d = ok(loadCourseDetail(root, "a", K1, opts()));
    const text = JSON.stringify(d);
    for (const id of [V1, V2, V3, LONG1, "FAKE-", ...X]) expect(text, id).not.toContain(id);
    expect(d.qc).toMatchObject({ verdict: null, perTier: { FAIL: 2 } });
    expect(d.qc?.findings.map((f) => f.code)).toEqual(["OK_CODE", "other"]);
    expect(d.attempts[0].status).toBe("other");
  });
  it("own id unknown: failureClass text with an id is withheld, a plain token still shows", () => {
    for (const [fc, expected] of [["api 987654 failed", null], ["interrupted", "interrupted"]] as const) {
      resetPipelineCaches();
      mk({ ledger: [ledgerRow(K1, { golfapiId: undefined, status: "failed", failureClass: fc })] });
      const d = ok(loadCourseDetail(root, "a", K1, opts()));
      expect(d.attempts[0].failureClass).toBe(expected);
      expect(JSON.stringify(d)).not.toContain("987654");
    }
  });
  it("withholds evidence when this course's id is unknown (no ledger id, no work list)", () => {
    mk({ ledger: [ledgerRow(K1, { golfapiId: undefined })] });
    const d = ok(loadCourseDetail(root, "a", K1, opts()));
    expect(d.qc?.findings.map((f) => f.evidence)).toEqual([null, null]);
    expect(d.qc?.findings).toHaveLength(2);
  });
  it("a running course is current with its marker attempt and a running cell", () => {
    mk({ markers: { [K1]: marker(K1, { attempt: 2, started: T2 }) } });
    const d = ok(loadCourseDetail(root, "a", K1, opts()));
    expect(d).toMatchObject({ lane: "current", attempt: 2, runningSince: T2, stalled: false });
  });
  it("stalled when the driver is not alive", () => {
    mk({ markers: { [K1]: marker(K1) } });
    const d = ok(loadCourseDetail(root, "a", K1, opts({ isAlive: () => false })));
    expect(d).toMatchObject({ lane: "current", stalled: true });
    expect(d.stages.map((s) => s.state)).not.toContain("running");
  });
  it("pending: a key in toRun without rows and files", () => {
    mk();
    expect(ok(loadCourseDetail(root, "a", K2, opts()))).toMatchObject({ lane: "pending", attempts: [], stages: [], qc: null, hasLog: false });
  });
  it("unknown: only a runs folder", () => {
    mk({ files: { [`runs/${K3}/note.txt`]: "x" } });
    expect(ok(loadCourseDetail(root, "a", K3, opts()))).toMatchObject({ lane: "unknown" });
  });
  it("404 course not found when the run has no record at all", () => {
    mk();
    expect(loadCourseDetail(root, "a", K3, opts())).toEqual({ ok: false, status: 404, error: "course not found" });
  });
  it("404 for an unlisted run, 400 for a bad key", () => {
    mk();
    expect(loadCourseDetail(root, "zz", K1, opts())).toMatchObject({ ok: false, status: 404, error: "no such run" });
    expect(loadCourseDetail(root, "a", "../x", opts())).toMatchObject({ ok: false, status: 400 });
  });
  it("qc is null for a missing, broken, wrong-shaped, folder or symlinked file", () => {
    for (const body of [null, "not json", "[1]", "{}"]) {
      resetPipelineCaches();
      const dir = mk({ files: body === null ? {} : { [`runs/${K1}/qc.json`]: body } });
      expect(ok(loadCourseDetail(root, "a", K1, opts())).qc, String(body)).toBeNull();
      fs.rmSync(path.join(dir, "runs", K1, "qc.json"), { force: true });
    }
  });
  it("qc is null when qc.json is a directory", () => {
    const dir = mk({ files: {} });
    fs.mkdirSync(path.join(dir, "runs", K1, "qc.json"), { recursive: true });
    expect(ok(loadCourseDetail(root, "a", K1, opts())).qc).toBeNull();
  });
  it("qc is null for a symlinked file", () => {
    const dir = mk({ files: {} });
    const target = path.join(dir, "elsewhere.json");
    fs.writeFileSync(target, JSON.stringify(qcJson));
    fs.symlinkSync(target, path.join(dir, "runs", K1, "qc.json"));
    expect(ok(loadCourseDetail(root, "a", K1, opts())).qc).toBeNull();
  });
});

describe("the drill-down agrees with the board", () => {
  const K4 = "44444444-4444-4444-8444-444444444444";
  it("same lane for every course, same status and attempt for completed ones", () => {
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K1, K2, K3, K4] }),
      ledger: [
        ledgerRow(K1, { attempt: 1, status: "ok" }),
        ledgerRow(K2, { attempt: 1, status: "failed", failureClass: "timeout", ended: T1 }),
        ledgerRow(K2, { attempt: 2, status: "failed", failureClass: "timeout", ended: null }),
      ],
      markers: { [K4]: marker(K4) },
    });
    const board = (loadBoard(root, "a", opts()) as { board: { pending: { key: string }[]; current: { key: string }[]; completed: { key: string; status: string; attempt: number }[] } }).board;
    const laneOnBoard = (k: string): string =>
      board.completed.some((c) => c.key === k) ? "completed" : board.current.some((c) => c.key === k) ? "current" : board.pending.some((c) => c.key === k) ? "pending" : "unknown";
    expect(([K1, K2, K3, K4]).map(laneOnBoard)).toEqual(["completed", "completed", "pending", "current"]);
    for (const k of [K1, K2, K3, K4]) {
      const r = loadCourseDetail(root, "a", k, opts());
      if (!r.ok) throw new Error(r.error);
      expect(r.course.lane, k).toBe(laneOnBoard(k));
      const c = board.completed.find((x) => x.key === k);
      if (c) expect([r.course.attempts[0].status, r.course.attempt], k).toEqual([c.status, c.attempt]);
    }
  });
});

describe("loadBoard courses", () => {
  it("returns one row per course and never carries a vendor id", () => {
    const wl = path.join(root, "worklist.csv");
    fs.writeFileSync(wl, `golfapi_id,key,class,shard,state,region\nVENDORID-AAA-111,${K1},RUN,0,AZ,w\nVENDORID-BBB-222,${K2},RUN,0,AZ,w\nVENDORID-CCC-333,${K3},NEEDS_SEED,0,NV,w\n`);
    makeRun(root, "a", {
      run: runFileJson({ toRun: [K1], worklist: { path: wl, sha256: "x", rows: 3 } }),
      ledger: [ledgerRow(K2, { golfapiId: "VENDORID-BBB-222", status: "failed", failureClass: "bad VENDORID-BBB-222 here" })],
    });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.courses.map((c) => [c.key, c.status])).toEqual([[K1, "pending"], [K3, "notInThisStart"], [K2, "failed"]]);
    const text = JSON.stringify(r.board);
    for (const v of ["VENDORID-AAA-111", "VENDORID-BBB-222", "VENDORID-CCC-333"]) expect(text).not.toContain(v);
  });
  it("a junk work-list key gives no row and appears nowhere in the response", () => {
    const wl = path.join(root, "worklist.csv");
    const junk = "JUNKKEY-" + "z".repeat(300);
    fs.writeFileSync(wl, `golfapi_id,key,class,shard,state,region\nIDX-1,VENDORID-AAA-111,RUN,0,AZ,w\nIDX-2,${junk},RUN,0,AZ,w\nIDX-3,${K1},RUN,0,AZ,w\n`);
    makeRun(root, "a", { run: runFileJson({ toRun: [], worklist: { path: wl, sha256: "x", rows: 3 } }) });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.courses.map((c) => c.key)).toEqual([K1]);
    const text = JSON.stringify(r.board);
    expect(text).not.toContain("VENDORID-AAA-111");
    expect(text).not.toContain("JUNKKEY-");
  });
  describe("names file next to the work list", () => {
    const listText = `golfapi_id,key,class,shard,state,region\nVENDORID-AAA-111,${K1},RUN,0,AZ,w\nVENDORID-BBB-222,${K2},RUN,0,AZ,w\nVENDORID-CCC-333,${K3},RUN,0,NV,w\n`;
    const names = (courses: Record<string, unknown>): string => JSON.stringify({ names: 1, courses });
    function setup(namesText: string | null, spec: Parameters<typeof makeRun>[2] = {}) {
      const wl = path.join(root, "worklist.csv");
      fs.writeFileSync(wl, listText);
      if (namesText !== null) fs.writeFileSync(`${wl}.names.json`, namesText);
      makeRun(root, "a", { run: runFileJson({ toRun: [K1], worklist: { path: wl, sha256: "x", rows: 3 } }), ...spec });
      const r = loadBoard(root, "a", opts());
      if (!r.ok) throw new Error(r.error);
      return { r, wl };
    }
    const nameOf = (r: ReturnType<typeof setup>["r"], key: string) => r.board.courses.find((c) => c.key === key)?.name;

    it("a never-started list row and a pending row get their name from the file", () => {
      const { r } = setup(names({ [K1]: { name: "Pebble Links", city: "Reno", state: "NV" }, [K3]: { name: "Desert Pines" } }));
      expect(nameOf(r, K3)).toBe("Desert Pines");
      expect(nameOf(r, K1)).toBe("Pebble Links");
      expect(r.board.pending?.find((p) => p.key === K1)?.name).toBe("Pebble Links");
      expect(nameOf(r, K2)).toBeNull();
    });
    it("a name from the run wins over the file", () => {
      const { r } = setup(names({ [K2]: { name: "File Name" } }), {
        ledger: [ledgerRow(K2, { golfapiId: "VENDORID-BBB-222" })], timing: { [K2]: timingJson(K2, { seed: T1 }) },
      });
      expect(nameOf(r, K2)).toBe("Some Golf Links");
    });
    it("a file over 1 MB is ignored", () => {
      const big = names({ [K3]: { name: "Desert Pines" } }) + " ".repeat(1_000_001);
      expect(nameOf(setup(big).r, K3)).toBeNull();
    });
    it("a symlinked names file is ignored", () => {
      const real = path.join(root, "real-names.json");
      fs.writeFileSync(real, names({ [K3]: { name: "Desert Pines" } }));
      const wl = path.join(root, "worklist.csv");
      fs.writeFileSync(wl, listText);
      fs.symlinkSync(real, `${wl}.names.json`);
      makeRun(root, "a", { run: runFileJson({ toRun: [], worklist: { path: wl, sha256: "x", rows: 3 } }) });
      const r = loadBoard(root, "a", opts());
      if (!r.ok) throw new Error(r.error);
      expect(r.board.courses.find((c) => c.key === K3)?.name).toBeNull();
    });
    it("a missing, malformed or wrong-shaped file leaves names null", () => {
      for (const t of [null, "{oops", JSON.stringify({ names: 2, courses: {} })]) {
        resetPipelineCaches();
        fs.rmSync(path.join(root, "a"), { recursive: true, force: true });
        expect(nameOf(setup(t).r, K3), String(t)).toBeNull();
      }
    });
    it("a key that is not in the list is not used", () => {
      const { r } = setup(names({ [K3]: { name: "Desert Pines" }, "44444444-4444-4444-8444-444444444444": { name: "Stranger" } }));
      expect(JSON.stringify(r.board)).not.toContain("Stranger");
    });
    it("PRIVACY: an id that crosses the 120-character cut leaves no piece of 6 or more characters", () => {
      const { r } = setup(names({ [K3]: { name: "x".repeat(108) + "VENDORID-AAA-111 tail" } }));
      const text = JSON.stringify(r.board);
      const id = "VENDORID-AAA-111";
      for (let i = 0; i + 6 <= id.length; i++) for (let n = 6; i + n <= id.length; n++) expect(text, id.slice(i, i + n)).not.toContain(id.slice(i, i + n));
    });
    it("PRIVACY: an id used as a name or as a key reaches no part of the response", () => {
      const { r } = setup(names({ "VENDORID-AAA-111": { name: "Club" }, [K3]: { name: "VENDORID-CCC-333 Pines" }, [K2]: { name: "Top VENDORID-BBB-222" } }));
      const text = JSON.stringify(r.board);
      for (const v of ["VENDORID-AAA-111", "VENDORID-BBB-222", "VENDORID-CCC-333"]) expect(text).not.toContain(v);
      expect(nameOf(r, K3)).toContain("Pines");
    });
  });
  it("a run with no run file has rows from the ledger only", () => {
    makeRun(root, "a", { ledger: [ledgerRow(K1)] });
    const r = loadBoard(root, "a", opts());
    if (!r.ok) throw new Error(r.error);
    expect(r.board.courses.map((c) => c.status)).toEqual(["done"]);
    expect(r.board.counts.pending).toBeNull();
  });
});
