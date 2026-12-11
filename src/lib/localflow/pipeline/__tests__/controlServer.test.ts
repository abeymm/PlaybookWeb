import { describe, it, expect, beforeEach, vi, afterEach, type Mock } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { loadBoard, loadCourseDetail, resetPipelineCaches, type ServerOpts } from "../server";
import { requestPause, requestStop, resumeRun, type SpawnRequest } from "../controlServer";
import { buildResumeSpec } from "../control";
import { parseRunFile } from "../runfile";
import { K1, K2, K3, T0, T1, makeRun, tempRoot, runFileJson, ledgerRow, marker } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const SECRET = "SEKRET-VALUE-123456";
const GKEY = "GOLFKEY-VALUE-98765";
const ID = "grp/a";
let clock = NOW;
let root: string;
let base: string;
let wl: string;
let alive: Set<number>;
let groups: Set<number>;
let loadSecret: Mock<() => string | null>;
let calls: SpawnRequest[];
let behaviour: "start" | "exit" | "exit-quiet" | "hang" | "start-exit0" | "start-exit1";
let launch: Record<string, unknown>;

function sha(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
const runPath = (): string => path.join(root, ID, "state", "run.json");
const readRunJson = (): Record<string, unknown> => JSON.parse(fs.readFileSync(runPath(), "utf8"));
const writeRunJson = (o: Record<string, unknown>): void => fs.writeFileSync(runPath(), JSON.stringify(o));

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: (p) => alive.has(p), killGroup: (p) => { if (!groups.has(p)) throw Object.assign(new Error("gone"), { code: "ESRCH" }); }, now: () => clock, env: { GOLFAPI_KEY: GKEY },
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret, sleep: async () => { clock += 250; }, spawnDetached,
    ...over,
  };
}

function spawnDetached(req: SpawnRequest) {
  calls.push(req);
  let code: number | null = null;
  const cbs: ((c: number | null) => void)[] = [];
  const fd = req.options.stdio[1];
  if (behaviour === "start" || behaviour === "start-exit0" || behaviour === "start-exit1") {
    writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:31:00.000000+00:00", pid: 5555 });
    if (behaviour === "start") alive.add(5555);
    if (behaviour === "start-exit0") code = 0;
    if (behaviour === "start-exit1") code = 1;
  } else if (behaviour === "exit") {
    fs.writeSync(fd, `noise line\nbatch refused to start: another batch is running (pid 12)\nTraceback x\nusage: ${String(launch.script)} [-h] ${SECRET} ${GKEY}\n`);
    code = 1;
  } else if (behaviour === "exit-quiet") {
    fs.writeSync(fd, "just chatter\n");
    code = 1;
  }
  return { onExit: (cb: (c: number | null) => void) => (code !== null ? cb(code) : void cbs.push(cb)), unref: () => undefined };
}

function setup(runOver: Record<string, unknown> = {}, launchOver: Record<string, unknown> = {}): void {
  base = tempRoot();
  root = path.join(base, "runs");
  const scriptDir = path.join(base, "Train", "segformer_green", "golfapi_pipeline", "golfapi");
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(base, "bin"), { recursive: true });
  fs.mkdirSync(path.join(base, "db"));
  fs.writeFileSync(path.join(scriptDir, "batch_us.py"), "# x");
  fs.writeFileSync(path.join(base, "bin", "python"), "");
  wl = path.join(base, "worklist-file.csv");
  fs.writeFileSync(wl, "key,golfapi_id\n");
  launch = {
    python: path.join(base, "bin", "python"), script: path.join(scriptDir, "batch_us.py"), cwd: path.join(base, "Train"),
    argv: ["--out-root", path.join(root, ID), "--worklist", wl, "--db-dir", path.join(base, "db"), "--stages", "seed", "--", "--read-stats"],
    env: { CD_UPLOAD: "none" }, secretEnv: [], ...launchOver,
  };
  makeRun(root, ID, {
    run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1, K2], control: { version: 1 }, launch, worklist: { path: wl, sha256: sha(wl) }, ...runOver }),
    ledger: [ledgerRow(K1, { started: T0, ended: T0, status: "failed", failureClass: "interrupted" })],
  });
}

beforeEach(() => {
  resetPipelineCaches();
  clock = NOW;
  alive = new Set();
  groups = new Set();
  loadSecret = vi.fn<() => string | null>(() => SECRET);
  calls = [];
  behaviour = "start";
  setup();
});
afterEach(() => vi.restoreAllMocks());

const waitFile = (): string => path.join(root, ID, "state", "control", "stop.json");
const logs = (): string[] => {
  const d = path.join(root, ID, "state", "control");
  return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.startsWith("driver.")) : [];
};

describe("board control", () => {
  it("a live run with a current driver can be stopped", () => {
    alive.add(4242);
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ phase: "running", canStop: true, canResume: false });
  });
  it("a dead run with a clean start is paused and resumable; interrupted counted apart", () => {
    const r = loadBoard(root, ID, opts());
    if (!r.ok) throw new Error("no board");
    expect(r.board.control).toMatchObject({ phase: "paused", resumable: true, canResume: true, resumeBlocked: null, unfinished: 2 });
    expect(r.board.counts).toMatchObject({ pending: 2, failed: 0 });
  });
  it("a waiting stop request on a live run gives stopping", () => {
    alive.add(4242);
    fs.mkdirSync(path.dirname(waitFile()), { recursive: true });
    fs.writeFileSync(waitFile(), "{}");
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ phase: "stopping", canStop: false });
  });
  it("an old run without a recorded start is stopped with the older-driver sentence", () => {
    setup({ control: undefined, launch: undefined });
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ phase: "stopped", resumable: false, canResume: false, resumeBlocked: expect.stringContaining("older driver code") });
  });
  it("ended finished gives finished and a run without a run file gives unknown", () => {
    setup({ ended: { at: T1, reason: "finished" } });
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ phase: "finished", endedAt: T1 });
    makeRun(root, "only-ledger", { ledger: [ledgerRow(K1)] });
    resetPipelineCaches();
    const u = loadBoard(root, "only-ledger", opts());
    expect(u.ok && u.board.control).toMatchObject({ phase: "unknown", canResume: false });
  });
  it("endedAt is null while alive even when ended is on disk", () => {
    setup({ ended: { at: T1, reason: "stopped" } });
    alive.add(4242);
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control.endedAt).toBeNull();
  });
  it("a changed work list makes the run not resumable, and the hash is not recomputed on every poll", () => {
    const spy = vi.spyOn(fs, "readFileSync");
    const reads = (): number => spy.mock.calls.filter((c) => String(c[0]).endsWith("worklist-file.csv")).length;
    loadBoard(root, ID, opts());
    clock += 10_000;
    loadBoard(root, ID, opts());
    expect(reads()).toBeLessThanOrEqual(1);
    const before = reads();
    clock += 10_000;
    loadBoard(root, ID, opts());
    expect(reads()).toBe(before);
    fs.writeFileSync(wl, "key,golfapi_id\nchanged\n");
    clock += 10_000;
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control.resumeBlocked).toBe("The work list changed since this run started (--worklist).");
  });
  it("course detail carries resumable; nothing from launch is in either response", () => {
    const d = loadCourseDetail(root, ID, K1, opts());
    expect(d.ok && d.course.run.resumable).toBe(true);
    const text = JSON.stringify([d, loadBoard(root, ID, opts())]);
    for (const v of [launch.python, launch.script, launch.cwd, wl]) expect(text).not.toContain(String(v));
    expect(text).not.toContain(base);
  });
  it("a cached blocker is refreshed after about 5 s", () => {
    loadBoard(root, ID, opts());
    fs.writeFileSync(wl, "other\n");
    const same = loadBoard(root, ID, opts());
    expect(same.ok && same.board.control.resumable).toBe(true);
    clock += 6000;
    const later = loadBoard(root, ID, opts());
    expect(later.ok && later.board.control.resumable).toBe(false);
  });
});

describe("requestStop", () => {
  it("writes stop.json atomically and answers stopping", () => {
    alive.add(4242);
    const r = requestStop(root, ID, opts());
    expect(r).toMatchObject({ ok: true, phase: "stopping" });
    expect(JSON.parse(fs.readFileSync(waitFile(), "utf8"))).toEqual({ requestedAt: new Date(NOW).toISOString(), by: "console" });
    expect(fs.readdirSync(path.dirname(waitFile()))).toEqual(["stop.json"]);
  });
  it("a second request while one waits is ok and leaves the file alone", () => {
    alive.add(4242);
    requestStop(root, ID, opts());
    clock += 5000;
    const before = fs.readFileSync(waitFile(), "utf8");
    expect(requestStop(root, ID, opts())).toMatchObject({ ok: true, phase: "stopping" });
    expect(fs.readFileSync(waitFile(), "utf8")).toBe(before);
  });
  it("refuses when the run is not alive", () => {
    expect(requestStop(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    expect(fs.existsSync(waitFile())).toBe(false);
  });
  it("refuses for an older driver, with the stop sentence", () => {
    setup({ control: undefined });
    alive.add(4242);
    expect(requestStop(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("Ctrl-C") });
  });
  it("refuses when state/control is a link", () => {
    alive.add(4242);
    const elsewhere = path.join(base, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(root, ID, "state", "control"));
    expect(requestStop(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });
  it("404 for a run the server does not list", () => {
    expect(requestStop(root, "nope", opts())).toMatchObject({ ok: false, status: 404 });
  });
});

describe("resumeRun", () => {
  it("starts the driver with the exact spec, detached, and answers running", async () => {
    const r = await resumeRun(root, ID, opts());
    expect(r).toMatchObject({ ok: true, phase: "running" });
    expect(calls).toHaveLength(1);
    const l = parseRunFile(runFileJson({ launch }))?.launch;
    const checked = { python: path.join(base, "bin", "python"), script: fs.realpathSync(String(launch.script)), cwd: fs.realpathSync(String(launch.cwd)) };
    const spec = buildResumeSpec(l as never, checked);
    expect(calls[0]).toMatchObject({ command: spec.command, args: spec.args });
    expect(calls[0].options).toMatchObject({ cwd: spec.cwd, detached: true });
    expect(calls[0].options.stdio[0]).toBe("ignore");
    expect(calls[0].options.env.CD_UPLOAD).toBe("none");
    expect(loadSecret).not.toHaveBeenCalled();
  });
  it("one log with a header line that says resume and holds no command, env or secret", async () => {
    setup({}, { secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    const r = await resumeRun(root, ID, opts());
    expect(calls[0].options.env).toMatchObject({ PLAYBOOK_ID_SECRET: SECRET, GOLFAPI_KEY: GKEY });
    const files = logs();
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^driver\.\d{8}T\d{6}Z\.log$/);
    const text = fs.readFileSync(path.join(root, ID, "state", "control", files[0]), "utf8");
    expect(text.trim().split("\n")).toHaveLength(1);
    expect(text).toContain("resume");
    for (const v of [SECRET, GKEY, String(launch.python), String(launch.script), base]) {
      expect(text).not.toContain(v);
      expect(JSON.stringify(r)).not.toContain(v);
    }
  });
  it("a child that refuses at once gives a failure with scrubbed detail", async () => {
    setup({}, { secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    behaviour = "exit";
    const r = await resumeRun(root, ID, opts());
    expect(r).toMatchObject({ ok: false, status: 500, error: expect.stringContaining("ended right after starting") });
    const detail = (r as { detail: string }).detail;
    expect(detail).toContain("batch refused to start: another batch is running (pid 12)");
    expect(detail).not.toContain("noise line");
    expect(detail).not.toContain("Traceback");
    for (const v of [SECRET, GKEY, String(launch.script), base]) expect(JSON.stringify(r)).not.toContain(v);
    expect(detail.length).toBeLessThanOrEqual(600);
  });
  it("a child that ends without a useful line gives null detail and the folder sentence", async () => {
    behaviour = "exit-quiet";
    expect(await resumeRun(root, ID, opts())).toMatchObject({
      ok: false, status: 500, detail: null, error: "The driver ended right after starting. Its output is in state/control/ in the run folder.",
    });
  });
  it("a start that never shows up is ok with the still-starting note", async () => {
    behaviour = "hang";
    const r = await resumeRun(root, ID, opts());
    expect(r).toMatchObject({ ok: true, phase: "paused", note: "Still starting. The board updates when the driver is up." });
  });
  it("a second call while one is in flight is refused; only one spawn", async () => {
    behaviour = "hang";
    const first = resumeRun(root, ID, opts());
    const second = await resumeRun(root, ID, opts());
    expect(second).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already in progress") });
    expect((await first).ok).toBe(true);
    expect(calls).toHaveLength(1);
  });
  it("refuses when alive and when the lock names a live pid on this host", async () => {
    alive.add(4242);
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    alive.clear();
    fs.writeFileSync(path.join(root, ID, "state", "lock.json"), JSON.stringify({ pid: 999, host: "test-host", startedAt: T1 }));
    alive.add(999);
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("lock") });
    expect(calls).toHaveLength(0);
    alive.clear();
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true });
  });
  it("C1: a leftover stop request with a dead driver does not block a resume", async () => {
    fs.mkdirSync(path.dirname(waitFile()), { recursive: true });
    fs.writeFileSync(waitFile(), "{}");
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true, phase: "running" });
    expect(calls).toHaveLength(1);
  });
  it("refuses with the blocker sentence and spawns nothing", async () => {
    fs.writeFileSync(wl, "changed\n");
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: "The work list changed since this run started (--worklist)." });
    expect(calls).toHaveLength(0);
  });
  it("blocker is recomputed fresh, not taken from the board cache", async () => {
    loadBoard(root, ID, opts());
    fs.writeFileSync(wl, "changed\n");
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false });
  });
  it("refuses when a needed secret cannot be loaded", async () => {
    setup({}, { secretEnv: ["PLAYBOOK_ID_SECRET"] });
    loadSecret.mockReturnValue(null);
    const r = await resumeRun(root, ID, opts({ secretAvailable: () => true }));
    expect(r).toMatchObject({ ok: false, status: 409, error: "The setting PLAYBOOK_ID_SECRET is not available to the console." });
    expect(calls).toHaveLength(0);
  });
  it("refuses when state/control is a link", async () => {
    const elsewhere = path.join(base, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(root, ID, "state", "control"));
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    expect(calls).toHaveLength(0);
  });
  it("404 for an unlisted run", async () => {
    expect(await resumeRun(root, "nope", opts())).toMatchObject({ ok: false, status: 404 });
  });
});

describe("live marker does not matter", () => {
  it("board still builds with a stalled marker counted as unfinished", () => {
    makeRun(root, ID, { markers: { [K1]: marker(K1) } });
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control.unfinished).toBeGreaterThanOrEqual(2);
  });
});

describe("resume hardening", () => {
  it("S1: the spawn uses the allowed python string, the real script and the real cwd, not the recorded strings", async () => {
    const recorded = `${base}/bin/../bin/python`;
    writeRunJson({ ...readRunJson(), launch: { ...launch, python: recorded } });
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true });
    expect(calls[0].args[1]).toBe(path.join(base, "bin", "python"));
    expect(calls[0].args[1]).not.toBe(recorded);
    expect(calls[0].args[3]).toBe(fs.realpathSync(String(launch.script)));
    expect(calls[0].options.cwd).toBe(fs.realpathSync(String(launch.cwd)));
  });
  it("S1: a relative script that would resolve to a planted file is refused", async () => {
    setup({}, { script: "../Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py", cwd: path.join(root, ID, "state") });
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: "The recorded start command uses a relative path (script)." });
    expect(calls).toHaveLength(0);
  });
  it("S2: PATH and AWS settings come from the console, never from the run", async () => {
    setup({}, { env: { CD_UPLOAD: "none", PATH: "/evil/bin" } });
    await resumeRun(root, ID, opts({ env: { PATH: "/server/bin", GOLFAPI_KEY: GKEY } }));
    expect(calls[0].options.env.PATH).toBe("/server/bin");
    expect(calls[0].options.env.CD_UPLOAD).toBe("none");
  });
  it("S4: the log is created exclusively; a planted link at its name is refused and not followed", async () => {
    const dir = path.join(root, ID, "state", "control");
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(base, "victim.txt");
    fs.writeFileSync(target, "keep");
    fs.symlinkSync(target, path.join(dir, "driver.20261210T233000Z.log"));
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: "A start log with this time already exists. Try again in a second." });
    expect(fs.readFileSync(target, "utf8")).toBe("keep");
    expect(calls).toHaveLength(0);
  });
  it("S4: a log that cannot be opened gives a clean failure, not a throw", async () => {
    const real = fs.openSync;
    vi.spyOn(fs, "openSync").mockImplementation(((p: fs.PathLike, ...rest: unknown[]) => {
      if (String(p).includes("driver.")) throw Object.assign(new Error("denied"), { code: "EACCES" });
      return (real as (...a: unknown[]) => number)(p, ...rest);
    }) as typeof fs.openSync);
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, detail: null });
    expect(calls).toHaveLength(0);
  });
  it("S4: the stop temp file is created with wx and a random name, and does not stay", () => {
    alive.add(4242);
    const spy = vi.spyOn(fs, "writeFileSync");
    requestStop(root, ID, opts());
    const call = spy.mock.calls.find((c) => String(c[0]).includes("stop.json.tmp-"));
    expect(call?.[2]).toMatchObject({ flag: "wx" });
    expect(String(call?.[0])).toMatch(/stop\.json\.tmp-[0-9a-f]{16}$/);
    expect(fs.readdirSync(path.dirname(waitFile()))).toEqual(["stop.json"]);
  });
  it("S5: a work list over 64 MB is refused without being read", async () => {
    fs.truncateSync(wl, 70 * 1024 * 1024);
    const spy = vi.spyOn(fs, "readFileSync");
    const r = await resumeRun(root, ID, opts());
    expect(r).toMatchObject({ ok: false, status: 409, error: "The work list file is too large to check (--worklist)." });
    expect(spy.mock.calls.some((c) => String(c[0]).endsWith("worklist-file.csv"))).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe("waiting for the start", () => {
  it("a new startedAt that appears on the third poll counts as started", async () => {
    behaviour = "hang";
    let n = 0;
    const sleep = async (): Promise<void> => {
      n++;
      clock += 250;
      if (n === 3) {
        writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:31:00.000000+00:00", pid: 5555 });
        alive.add(5555);
      }
    };
    expect(await resumeRun(root, ID, opts({ sleep }))).toMatchObject({ ok: true, phase: "running" });
    expect(n).toBe(3);
  });
  it("a child that exits with no new startedAt is a failure", async () => {
    behaviour = "exit-quiet";
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 500 });
  });
  it("a child that exits 0 after a new startedAt counts as started (a short run finished between polls)", async () => {
    behaviour = "start-exit0";
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true, phase: "running", note: "The driver ran and ended." });
  });
  it("a child that exits non-zero after a new startedAt is a failure", async () => {
    behaviour = "start-exit1";
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 500 });
  });
});

describe("control cache", () => {
  it("right after requestStop the board says stopping and canStop is false, with no cache delay", () => {
    alive.add(4242);
    const before = loadBoard(root, ID, opts());
    expect(before.ok && before.board.control).toMatchObject({ phase: "running", canStop: true });
    requestStop(root, ID, opts());
    const after = loadBoard(root, ID, opts());
    expect(after.ok && after.board.control).toMatchObject({ phase: "stopping", canStop: false });
  });
  it("a resume drops the cached blocker of the run", async () => {
    behaviour = "hang";
    const first = loadBoard(root, ID, opts());
    expect(first.ok && first.board.control.resumable).toBe(true);
    await resumeRun(root, ID, opts());
    fs.writeFileSync(wl, "changed after resume\n");
    const after = loadBoard(root, ID, opts());
    expect(after.ok && after.board.control.resumable).toBe(false);
  });
});

describe("resume waits for an earlier course process", () => {
  const WAIT = "A course process from the earlier start still seems to be running (checked by process id). Resume becomes available when it ends.";
  const withMarker = (m: Record<string, unknown> = {}) => makeRun(root, ID, { markers: { [K1]: marker(K1, { pid: 7777, ...m }) } });
  it("a dead driver with a live process group: wait set, canResume false, phase paused, resumable true", () => {
    withMarker();
    groups.add(7777);
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ phase: "paused", resumable: true, canResume: false, resumeWait: WAIT });
  });
  it("the wait clears within one poll after the group ends; a live plain pid without a group does not wait", () => {
    withMarker();
    groups.add(7777);
    const r1 = loadBoard(root, ID, opts());
    expect(r1.ok && r1.board.control.resumeWait).toBe(WAIT);
    groups.delete(7777);
    alive.add(7777);
    const r2 = loadBoard(root, ID, opts());
    expect(r2.ok && r2.board.control).toMatchObject({ resumeWait: null, canResume: true });
  });
  it("only a clean success or EPERM counts as alive; ESRCH and any other error do not", () => {
    withMarker();
    const board = (killGroup: (p: number) => void) => (loadBoard(root, ID, opts({ killGroup })) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait;
    const fail = (code: string) => () => { throw Object.assign(new Error(code), { code }); };
    expect(board(() => undefined)).toBe(WAIT);
    expect(board(fail("EPERM"))).toBe(WAIT);
    expect(board(fail("ESRCH"))).toBeNull();
    expect(board(fail("EINVAL"))).toBeNull();
    expect(board(() => { throw new Error("no code"); })).toBeNull();
  });
  it("pids outside 1 < pid < 2**31 or not whole are never probed", () => {
    const probed: number[] = [];
    for (const pid of [0, 1, -5, 2 ** 31, 2 ** 53, 1e300, 1.5]) {
      withMarker({ pid });
      const r = loadBoard(root, ID, opts({ killGroup: (p) => void probed.push(p) })) as { board: { control: { resumeWait: unknown } } };
      expect(r.board.control.resumeWait).toBeNull();
    }
    expect(probed).toEqual([]);
    withMarker({ pid: 2 ** 31 - 1 });
    expect((loadBoard(root, ID, opts({ killGroup: (p) => void probed.push(p) })) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait).toBe(WAIT);
    expect(probed).toEqual([2 ** 31 - 1]);
  });
  it("a dead group: Resume is offered", () => {
    withMarker();
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control).toMatchObject({ resumeWait: null, canResume: true });
  });
  it("a live driver: null", () => {
    withMarker();
    groups.add(7777);
    alive.add(4242);
    const r = loadBoard(root, ID, opts());
    expect(r.ok && r.board.control.resumeWait).toBeNull();
  });
  it("a marker without a valid pid is ignored", () => {
    groups.add(0);
    groups.add(-5);
    withMarker({ pid: null });
    expect((loadBoard(root, ID, opts()) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait).toBeNull();
    withMarker({ pid: 0 });
    expect((loadBoard(root, ID, opts()) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait).toBeNull();
    withMarker({ pid: -5 });
    expect((loadBoard(root, ID, opts()) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait).toBeNull();
    withMarker({ pid: 1.5 });
    expect((loadBoard(root, ID, opts()) as { board: { control: { resumeWait: unknown } } }).board.control.resumeWait).toBeNull();
  });
  it("resumeRun is refused with the sentence, checked fresh, and spawns nothing", async () => {
    loadBoard(root, ID, opts());
    withMarker();
    groups.add(7777);
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: WAIT });
    expect(calls).toHaveLength(0);
    groups.clear();
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true });
  });
  it("the driver's own refusal line comes through the failure detail; the pid digits are kept", async () => {
    behaviour = "exit";
    const r = await resumeRun(root, ID, opts());
    expect((r as { detail: string }).detail).toContain("batch refused to start: another batch is running (pid 12)");
  });
});

describe("requestPause", () => {
  const pauseFile = (): string => path.join(root, ID, "state", "control", "pause.json");
  const NO_PAUSE = "This run was started by driver code that has no pause. Stop is available.";
  beforeEach(() => setup({ control: { version: 2 } }));

  it("writes pause.json atomically and answers pausing with the fixed note", () => {
    alive.add(4242);
    expect(requestPause(root, ID, opts())).toEqual({ ok: true, phase: "pausing", note: "Pause requested. Running courses finish first; this can take several minutes." });
    expect(JSON.parse(fs.readFileSync(pauseFile(), "utf8"))).toEqual({ requestedAt: new Date(NOW).toISOString(), by: "console" });
    expect(fs.readdirSync(path.dirname(pauseFile()))).toEqual(["pause.json"]);
  });
  it("refuses when not alive", () => {
    expect(requestPause(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    expect(fs.existsSync(pauseFile())).toBe(false);
  });
  it("refuses a version 1 driver with the no-pause sentence", () => {
    setup({ control: { version: 1 } });
    alive.add(4242);
    expect(requestPause(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: NO_PAUSE });
  });
  it("refuses a second pause and leaves the file alone", () => {
    alive.add(4242);
    requestPause(root, ID, opts());
    const before = fs.readFileSync(pauseFile(), "utf8");
    clock += 5000;
    expect(requestPause(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: "A pause request is already waiting." });
    expect(fs.readFileSync(pauseFile(), "utf8")).toBe(before);
  });
  it("refuses while a stop request waits", () => {
    alive.add(4242);
    requestStop(root, ID, opts());
    expect(requestPause(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: "A stop request is already waiting. Pause is not needed." });
    expect(fs.existsSync(pauseFile())).toBe(false);
  });
  it("refuses when state/control is a link, and 404 for an unlisted run", () => {
    alive.add(4242);
    const elsewhere = path.join(base, "elsewhere");
    fs.mkdirSync(elsewhere);
    fs.symlinkSync(elsewhere, path.join(root, ID, "state", "control"));
    expect(requestPause(root, ID, opts())).toMatchObject({ ok: false, status: 409 });
    expect(fs.readdirSync(elsewhere)).toEqual([]);
    expect(requestPause(root, "nope", opts())).toMatchObject({ ok: false, status: 404 });
  });
  it("uses wx and a random temp name, like stop", () => {
    alive.add(4242);
    const spy = vi.spyOn(fs, "writeFileSync");
    requestPause(root, ID, opts());
    const call = spy.mock.calls.find((c) => String(c[0]).includes("pause.json.tmp-"));
    expect(call?.[2]).toMatchObject({ flag: "wx" });
    expect(String(call?.[0])).toMatch(/pause\.json\.tmp-[0-9a-f]{16}$/);
  });
  it("the board says pausing with Stop offered; a stop after a pause is accepted and then stopping wins", () => {
    alive.add(4242);
    requestPause(root, ID, opts());
    const b = loadBoard(root, ID, opts());
    expect(b.ok && b.board.control).toMatchObject({ phase: "pausing", canStop: true, canPause: false, pauseBlocked: null });
    expect(requestStop(root, ID, opts())).toMatchObject({ ok: true, phase: "stopping" });
    const b2 = loadBoard(root, ID, opts());
    expect(b2.ok && b2.board.control).toMatchObject({ phase: "stopping", canStop: false, canPause: false });
  });
  it("a live version 2 run offers Pause; a live version 1 run says why not", () => {
    alive.add(4242);
    const b = loadBoard(root, ID, opts());
    expect(b.ok && b.board.control).toMatchObject({ phase: "running", canPause: true, pauseBlocked: null });
    setup({ control: { version: 1 } });
    alive.add(4242);
    const o = loadBoard(root, ID, opts());
    expect(o.ok && o.board.control).toMatchObject({ canPause: false, pauseBlocked: NO_PAUSE });
  });
  it("a leftover pause file with a dead driver: paused, not pausing, and Resume starts", async () => {
    fs.mkdirSync(path.dirname(pauseFile()), { recursive: true });
    fs.writeFileSync(pauseFile(), "{}");
    const b = loadBoard(root, ID, opts());
    expect(b.ok && b.board.control).toMatchObject({ phase: "paused", canResume: true, canPause: false });
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true });
  });
  it("ended reason paused: paused, or finished when nothing is left", () => {
    setup({ control: { version: 2 }, ended: { at: T1, reason: "paused" } });
    const b = loadBoard(root, ID, opts());
    expect(b.ok && b.board.control).toMatchObject({ phase: "paused", endedAt: T1, canResume: true });
    setup({ control: { version: 2 }, ended: { at: T1, reason: "paused" }, toRun: [K1] }, {});
    makeRun(root, ID, { ledger: [ledgerRow(K1, { started: T1, ended: T1, status: "ok" })] });
    const f = loadBoard(root, ID, opts());
    expect(f.ok && f.board.control).toMatchObject({ phase: "finished", unfinished: 0 });
  });
  it("unfinished counts a course failed in this start, one failed in an earlier start, and one never started, but not an ok one", () => {
    const K4 = "44444444-4444-4444-8444-444444444444";
    const K5 = "55555555-5555-4555-8555-555555555555";
    setup({ control: { version: 2 }, ended: { at: T1, reason: "paused" }, toRun: [K1, K2, K3, K4, K5] });
    makeRun(root, ID, { ledger: [
      ledgerRow(K1, { started: T1, ended: T1, status: "failed", failureClass: "timeout" }),
      ledgerRow(K2, { started: T0, ended: T0, status: "failed", failureClass: "timeout" }),
      ledgerRow(K4, { started: T1, ended: T1, status: "ok" }),
      ledgerRow(K5, { started: T1, ended: T1, status: "failed", failureClass: "interrupted" }),
    ] });
    const b = loadBoard(root, ID, opts());
    expect(b.ok && b.board.control.unfinished).toBe(4);
  });
});
