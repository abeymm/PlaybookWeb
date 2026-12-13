import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { planRun, resumeRun, startRun, type PlanRequest, type PlanResult } from "../controlServer";
import { loadBoard, resetPipelineCaches, type ServerOpts } from "../server";
import { addCourses, runToolChild, searchCourses } from "../worklistServer";
import { NO_TOOL, ID_SECRET_SENTENCE, CHANGED_SENTENCE, GENERIC_REFUSAL } from "../worklistTool";
import { NO_DB_DIR } from "../controlFacts";
import { K1, K2, makeRun, tempRoot, runFileJson, ledgerRow, startTok } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const SECRET = "SEKRET-VALUE-123456";
const MARK = "MARKER-VENDOR-ID-777";
const ID = "grp/a";
const SHA = "b".repeat(64);
let root: string;
let base: string;
let wl: string;
let alive: Set<number>;
let loadSecret: ReturnType<typeof vi.fn<() => string | null>>;
let calls: PlanRequest[];
let toolResult: (req: PlanRequest) => Promise<PlanResult>;

const res = (over: Partial<PlanResult> = {}): PlanResult => ({ code: 0, stdout: "", stderr: "", timedOut: false, overflow: false, ...over });
const searchOut = (): string => JSON.stringify({ search: 1, total: 60, courses: [{ key: K1, club: "Club A", course: "Links", city: "Reno", state: "NV", holes: 18, inList: false }] }) + "\n";
const addOut = (): string =>
  JSON.stringify({ add: 1, added: [{ key: K1, club: "Club A", course: "Links", city: "Reno", state: "NV", class: "RUN", flags: [] }], already: [K2], rows: 7, worklistSha256: SHA }) + "\n";

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: (p) => alive.has(p), killGroup: () => { throw Object.assign(new Error("gone"), { code: "ESRCH" }); }, now: () => NOW,
    env: { GOLFAPI_KEY: "GKEY-1", AWS_SECRET_ACCESS_KEY: "aws-sec", MY_TOKEN: "tok", PATH: "/usr/bin" },
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret, runTool: (req) => { calls.push(req); return toolResult(req); }, ...over,
  };
}

type Argv = (out: string, list: string, db: string) => string[];

function setup(launchOver: Record<string, unknown> = {}, withTool = true, argv?: Argv): void {
  base = tempRoot();
  root = path.join(base, "runs");
  const scriptDir = path.join(base, "Train", "segformer_green", "golfapi_pipeline", "golfapi");
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(base, "bin"), { recursive: true });
  fs.mkdirSync(path.join(base, "db"));
  fs.writeFileSync(path.join(scriptDir, "batch_us.py"), "# x");
  if (withTool) fs.writeFileSync(path.join(scriptDir, "worklist_tool.py"), "# tool");
  fs.writeFileSync(path.join(base, "bin", "python"), "");
  wl = path.join(base, "worklist-file.csv");
  fs.writeFileSync(wl, "key,golfapi_id\n");
  const launch = {
    python: path.join(base, "bin", "python"), script: path.join(scriptDir, "batch_us.py"), cwd: path.join(base, "Train"),
    argv: (argv ?? ((o, l, d) => ["--out-root", o, "--worklist", l, "--db-dir", d, "--stages", "seed", "--", "--read-stats"]))(path.join(root, ID), wl, path.join(base, "db")),
    env: { CD_UPLOAD: "none" }, secretEnv: [], ...launchOver,
  };
  makeRun(root, ID, { run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1], control: { version: 1 }, launch }), ledger: [ledgerRow(K1)] });
}

beforeEach(() => {
  resetPipelineCaches();
  alive = new Set();
  calls = [];
  loadSecret = vi.fn<() => string | null>(() => SECRET);
  toolResult = async () => res({ stdout: searchOut() });
  setup();
});

const search = (o: ServerOpts = opts(), query = "links") => searchCourses(root, ID, { query, state: "NV" }, o);
const add = (o: ServerOpts = opts(), keys = [K1, K2]) => addCourses(root, ID, keys, o);

describe("refusals (the tool is not run)", () => {
  it("a run that is not listed", async () => {
    expect(await searchCourses(root, "grp/none", { query: "ab" }, opts())).toMatchObject({ ok: false, status: 404 });
    expect(await addCourses(root, "grp/none", [K1], opts())).toMatchObject({ ok: false, status: 404 });
    expect(calls).toHaveLength(0);
  });
  it("a blocked recorded start gets the same sentence Start uses", async () => {
    setup({}, true, (o, l, d) => ["--out-root", o, "--worklist", l, "--db-dir", d, "--push-root=/x"]);
    const p = planRun(root, ID, opts());
    expect(p).toMatchObject({ ok: false, error: expect.stringContaining("uploads with settings given in the terminal") });
    const expected = (p as { error: string }).error;
    expect(await search()).toMatchObject({ ok: false, status: 409, error: expected, detail: null });
    expect(await add()).toMatchObject({ ok: false, status: 409, error: expected, detail: null });
    expect(calls).toHaveLength(0);
  });
  it("older driver code with no recorded start", async () => {
    makeRun(root, ID, { run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1] }) });
    resetPipelineCaches();
    expect(await search()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("older driver code") });
  });
  it("a missing tool file gives the fixed sentence", async () => {
    setup({}, false);
    expect(await search()).toMatchObject({ ok: false, status: 409, error: NO_TOOL });
    expect(await add()).toMatchObject({ ok: false, status: 409, error: NO_TOOL });
    expect(calls).toHaveLength(0);
  });
  it("a recorded start with no --db-dir", async () => {
    setup({}, true, (o, l) => ["--out-root", o, "--worklist", l, "--stages", "seed"]);
    expect(await search()).toMatchObject({ ok: false, status: 409, error: NO_DB_DIR });
  });
  it("no id secret: refused before the tool runs", async () => {
    loadSecret.mockReturnValue(null);
    expect(await search()).toMatchObject({ ok: false, status: 409, error: ID_SECRET_SENTENCE });
    expect(calls).toHaveLength(0);
  });
  it("bad input is 400 and the tool is not run", async () => {
    expect(await searchCourses(root, ID, { query: "--db-dir x" }, opts())).toMatchObject({ ok: false, status: 400 });
    expect(await searchCourses(root, ID, { query: "ab", state: "nv" }, opts())).toMatchObject({ ok: false, status: 400 });
    expect(await addCourses(root, ID, [], opts())).toMatchObject({ ok: false, status: 400 });
    expect(await addCourses(root, ID, [K1, K1], opts())).toMatchObject({ ok: false, status: 400 });
    expect(calls).toHaveLength(0);
  });
});

describe("the tool child", () => {
  it("search: checked python, args, cwd, limits and a clean environment with the id secret", async () => {
    const r = await search();
    expect(r).toMatchObject({ ok: true, search: { run: ID, total: 60, courses: [{ key: K1, name: "Club A · Links", place: "Reno, NV", holes: 18, inList: false }] } });
    expect(calls).toHaveLength(1);
    const c = calls[0];
    expect(c.command).toBe(path.join(base, "bin", "python"));
    expect(c.args).toEqual([
      "-B", "-u", path.join(fs.realpathSync(base), "Train", "segformer_green", "golfapi_pipeline", "golfapi", "worklist_tool.py"), "search",
      "--db-dir", fs.realpathSync(path.join(base, "db")), "--worklist", fs.realpathSync(wl), "--query", "links", "--state", "NV", "--limit", "50",
    ]);
    expect(c.options).toMatchObject({ timeoutMs: 20_000, maxBuffer: 1024 * 1024, cwd: fs.realpathSync(path.join(base, "Train")) });
    const names = Object.keys(c.options.env);
    expect(names.some((n) => n.startsWith("AWS_"))).toBe(false);
    expect(names).not.toContain("MY_TOKEN");
    expect(names).not.toContain("GOLFAPI_KEY");
    expect(c.options.env.PLAYBOOK_ID_SECRET).toBe(SECRET);
    expect(c.options.env.PYTHONDONTWRITEBYTECODE).toBe("1");
    expect(c.options.env.PATH).toBe("/usr/bin");
  });
  it("add: 90 s timeout, --only-runnable, one --key each, answer without hash", async () => {
    toolResult = async () => res({ stdout: addOut() });
    const r = await add();
    expect(r).toEqual({ ok: true, add: { run: ID, rows: 7, already: 1, notAdded: [], added: [{ key: K1, name: "Club A · Links", place: "Reno, NV", cls: "RUN", flags: [] }] } });
    expect(calls[0].options.timeoutMs).toBe(90_000);
    expect(calls[0].args).toEqual(expect.arrayContaining(["add", "--only-runnable", "--key", K1, "--key", K2]));
    expect(calls[0].options.env.PLAYBOOK_ID_SECRET).toBe(SECRET);
    expect(JSON.stringify(r)).not.toContain(SHA);
  });
  it("works while the driver is alive (adding is safe then)", async () => {
    alive.add(4242);
    expect(await search()).toMatchObject({ ok: true });
    toolResult = async () => res({ stdout: addOut() });
    expect(await add()).toMatchObject({ ok: true });
  });
});

describe("failures answer fixed sentences only", () => {
  const everything = (r: unknown): string => JSON.stringify(r);
  const clean = (r: unknown): void => {
    const t = everything(r);
    for (const bad of [MARK, SECRET, base, "worklist-file", "FAKE-VENDOR", "Traceback"]) expect(t).not.toContain(bad);
  };
  it("known refusals", async () => {
    toolResult = async () => res({ code: 2, stderr: "worklist_tool refused: work list changed while adding\n" });
    expect(await add()).toMatchObject({ ok: false, status: 409, error: CHANGED_SENTENCE, detail: null });
    toolResult = async () => res({ code: 2, stderr: "worklist_tool refused: id secret not available\n" });
    expect(await search()).toMatchObject({ ok: false, status: 409, error: ID_SECRET_SENTENCE });
  });
  it("unknown refusal text is never passed on", async () => {
    toolResult = async () => res({ code: 2, stderr: `worklist_tool refused: unknown key ${MARK} ${wl} ${SECRET}\n` });
    const r = await add();
    expect(r).toMatchObject({ ok: false, status: 409, error: GENERIC_REFUSAL, detail: null });
    clean(r);
  });
  it("timeout, overflow, other exit codes, unreadable output, a thrown error", async () => {
    const cases: [() => Promise<PlanResult>, RegExp][] = [
      [async () => res({ timedOut: true, code: null }), /took longer than 20 seconds/],
      [async () => res({ overflow: true, code: null }), /too much output/],
      [async () => res({ code: 1, stderr: `Traceback ${MARK} ${wl} ${SECRET}` }), /failed/],
      [async () => res({ code: 2, stderr: `usage: x\nerror: ${MARK}` }), /failed/],
      [async () => res({ stdout: `{"search": 2, "x": "${MARK}"}\n` }), /cannot read/],
      [async () => res({ stdout: searchOut() + searchOut() }), /cannot read/],
      [async () => { throw new Error(`${MARK} ${wl} ${SECRET}`); }, /failed/],
    ];
    for (const [fn, re] of cases) {
      toolResult = fn;
      const r = await search();
      expect(r).toMatchObject({ ok: false, status: 500, detail: null, error: expect.stringMatching(re) });
      clean(r);
    }
  });
  it("an add timeout says to check the list", async () => {
    toolResult = async () => res({ timedOut: true, code: null });
    expect(await add()).toMatchObject({ ok: false, status: 500, error: expect.stringMatching(/90 seconds.*Check the list/) });
  });
});

describe("one add at a time per work list", () => {
  it("a second add is refused while the first runs; search is not; the guard is released", async () => {
    let release: (r: PlanResult) => void = () => undefined;
    toolResult = (req) => (req.args.includes("add") ? new Promise<PlanResult>((r) => { release = r; }) : Promise.resolve(res({ stdout: searchOut() })));
    const first = add();
    await Promise.resolve();
    expect(await add()).toMatchObject({ ok: false, status: 409, error: "Courses are already being added to this list." });
    expect(await search()).toMatchObject({ ok: true });
    release(res({ stdout: addOut() }));
    expect(await first).toMatchObject({ ok: true });
    toolResult = async () => res({ stdout: addOut() });
    expect(await add()).toMatchObject({ ok: true });
  });
  it("the guard is released after a failure", async () => {
    toolResult = async () => { throw new Error("boom"); };
    expect(await add()).toMatchObject({ ok: false, status: 500 });
    toolResult = async () => res({ stdout: addOut() });
    expect(await add()).toMatchObject({ ok: true });
  });
});

const NOT_ADDING = "Courses are being added to this list. Try again when the add has finished.";
const STARTING = "A start is in progress for this list. Try again in a moment.";

describe("start and add exclude each other (same work list file)", () => {
  const shaOf = (): string => crypto.createHash("sha256").update(fs.readFileSync(wl)).digest("hex");
  const startedAt = (): string => String(JSON.parse(fs.readFileSync(path.join(root, ID, "state", "run.json"), "utf8")).startedAt);
  it("start and resume are refused while an add runs; they work after it", async () => {
    let release: (r: PlanResult) => void = () => undefined;
    toolResult = () => new Promise<PlanResult>((r) => { release = r; });
    const first = add();
    await Promise.resolve();
    expect(await startRun(root, ID, shaOf(), startedAt(), startTok(shaOf(), startedAt()), opts())).toMatchObject({ ok: false, status: 409, error: NOT_ADDING });
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: NOT_ADDING });
    release(res({ stdout: addOut() }));
    await first;
    expect(await resumeRun(root, ID, opts({ spawnDetached: () => ({ onExit: () => undefined, unref: () => undefined }), sleep: async () => undefined }))).not.toMatchObject({ error: NOT_ADDING });
  });
  it("an add is refused while a start is in flight; it works after it", async () => {
    let go = false;
    let wake: () => void = () => undefined;
    const o = opts({
      spawnDetached: () => ({ onExit: () => undefined, unref: () => undefined }),
      sleep: () => (go ? Promise.resolve() : new Promise<void>((r) => { wake = r; })),
    });
    const starting = startRun(root, ID, shaOf(), startedAt(), startTok(shaOf(), startedAt()), o);
    await new Promise((r) => setTimeout(r, 20));
    toolResult = async () => res({ stdout: addOut() });
    expect(await add()).toMatchObject({ ok: false, status: 409, error: STARTING });
    expect(calls).toHaveLength(0);
    go = true;
    wake();
    await starting;
    expect(await add()).toMatchObject({ ok: true });
  });
});

describe("the blockers always come from one fresh reading of the run file", () => {
  const rewriteWithoutLaunch = (): void => void makeRun(root, ID, { run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1], control: { version: 1 } }) });
  it("three blockers agree after run.json loses its launch (same startedAt, caches warm at different times)", async () => {
    const at = (ms: number) => opts({ now: () => NOW + ms });
    expect(loadBoard(root, ID, at(0))).toMatchObject({ ok: true, board: { control: { startBlocked: null, addBlocked: null } } });
    toolResult = async () => res({ stdout: searchOut() });
    expect(await searchCourses(root, ID, { query: "links" }, at(4000))).toMatchObject({ ok: true });
    rewriteWithoutLaunch();
    const b = loadBoard(root, ID, at(5500));
    const c = (b as { board: { control: { startBlocked: string | null; addBlocked: string | null; resumeBlocked: string | null } } }).board.control;
    expect(c.resumeBlocked).toEqual(expect.any(String));
    expect(c.startBlocked).toEqual(expect.any(String));
    expect(c.addBlocked).toEqual(expect.any(String));
  });
  it("start and add read the run file fresh: refused at once after the change", async () => {
    loadBoard(root, ID, opts());
    expect(await search()).toMatchObject({ ok: true });
    rewriteWithoutLaunch();
    expect(await search()).toMatchObject({ ok: false, status: 409 });
    expect(await add()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("older driver code") });
    expect(await startRun(root, ID, "a".repeat(64), "2026-12-10T23:10:00.000000+00:00", startTok("a".repeat(64), "2026-12-10T23:10:00.000000+00:00"), opts())).toMatchObject({ ok: false, status: 409 });
  });
});

describe("add refusals for runs the tool cannot serve", () => {
  it("own column names", async () => {
    for (const col of ["--id-col", "--key-col", "--class-col", "--shard-col"]) {
      setup({}, true, (o, l, d) => ["--out-root", o, "--worklist", l, "--db-dir", d, col, "x"]);
      expect(await add()).toMatchObject({ ok: false, status: 409, error: "This run uses its own column names. Add courses from the terminal." });
      toolResult = async () => res({ stdout: searchOut() });
      expect(await search()).toMatchObject({ ok: true });
    }
    expect(calls).toHaveLength(4);
  });
  it("a work list that is not a .csv file", async () => {
    setup({}, true, (o, _l, d) => ["--out-root", o, "--worklist", path.join(base, "list.tsv"), "--db-dir", d]);
    fs.writeFileSync(path.join(base, "list.tsv"), "x");
    expect(await add()).toMatchObject({ ok: false, status: 409, error: "The work list of this run is not a .csv file." });
  });
});

describe("at most 2 searches at once", () => {
  it("a third is refused until one ends", async () => {
    const waits: ((r: PlanResult) => void)[] = [];
    toolResult = () => new Promise<PlanResult>((r) => { waits.push(r); });
    const a = search();
    const b = search();
    await new Promise((r) => setTimeout(r, 10));
    expect(await search()).toMatchObject({ ok: false, status: 409, error: "A search is already running. Try again in a moment." });
    waits[0](res({ stdout: searchOut() }));
    await a;
    toolResult = async () => res({ stdout: searchOut() });
    expect(await search()).toMatchObject({ ok: true });
    waits[1](res({ stdout: searchOut() }));
    await b;
  });
});

describe("runToolChild (the real runner, with a harmless node child)", () => {
  const gone = async (pid: number): Promise<boolean> => {
    for (let i = 0; i < 40; i++) {
      try { process.kill(pid, 0); } catch { return true; }
      await new Promise((r) => setTimeout(r, 50));
    }
    return false;
  };
  const req = (code: string, timeoutMs: number, maxBuffer: number): PlanRequest => ({ command: process.execPath, args: ["-e", code], options: { cwd: process.cwd(), env: { PATH: process.env.PATH ?? "" }, timeoutMs, maxBuffer } });
  it("collects output and the exit code", async () => {
    expect(await runToolChild(req("console.log('hi'); console.error('e'); process.exit(3)", 5000, 1000))).toEqual({ code: 3, stdout: "hi\n", stderr: "e\n", timedOut: false, overflow: false });
  });
  it("a timeout kills the child", async () => {
    const r = await runToolChild(req("console.log(process.pid); setInterval(() => {}, 1000)", 400, 1000));
    expect(r.timedOut).toBe(true);
    expect(await gone(Number(r.stdout.trim()))).toBe(true);
  });
  it("output over the cap kills the child", async () => {
    const r = await runToolChild(req("console.log(process.pid); setInterval(() => process.stdout.write('x'.repeat(2000)), 1)", 10_000, 6000));
    expect(r.overflow).toBe(true);
    expect(await gone(Number(r.stdout.split("\n")[0]))).toBe(true);
  });
  it("a program that cannot start gives code null, not a throw", async () => {
    const r = await runToolChild({ command: "/no/such/program", args: [], options: { cwd: process.cwd(), env: {}, timeoutMs: 1000, maxBuffer: 1000 } });
    expect(r.code).toBeNull();
  });
});
