import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { PlanRequest, PlanResult, SpawnHandle, SpawnRequest } from "../controlFacts";
import { ADD_UNUSABLE, LIST_EXISTS, NO_TEMPLATE, newRunToken, NOT_EMPTY, ROOT_LINKED, STALE_CHECK, STILL_STARTING, TOO_OLD, TOOL_FAILED } from "../newRun";
import { createNewRun, planNewRun, templateUpload, templateUsable, uploadReady } from "../newRunServer";
import { listRuns, resetPipelineCaches, type ServerOpts } from "../server";
import { K1, makeRun, runFileJson, tempRoot, ledgerRow } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const TEMPLATE = "grp/a";
const T_STARTED = "2026-12-10T23:10:00.000000+00:00";
let base: string;
let root: string;
let realRoot: string;
let alive: Set<number>;
let toolCalls: PlanRequest[];
let spawns: SpawnRequest[];
let toolResult: (req: PlanRequest) => Promise<PlanResult>;
let driver: "writes" | "silent" | "fails";

const res = (over: Partial<PlanResult> = {}): PlanResult => ({ code: 0, stdout: "", stderr: "", timedOut: false, overflow: false, ...over });
const GOOD = JSON.stringify({ created: true, reused: false, rows: 0 }) + "\n";
const argAfter = (a: string[], flag: string): string => a[a.indexOf(flag) + 1];

/** A tool that does what the real one does on success: writes the header-only list. */
const makingTool = async (req: PlanRequest): Promise<PlanResult> => {
  const list = argAfter(req.args, "--worklist");
  fs.mkdirSync(path.dirname(list), { recursive: true });
  fs.writeFileSync(list, "golfapi_id,key,class,shard,state,region\n");
  return res({ stdout: GOOD });
};

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: (p) => alive.has(p), now: () => NOW, sleep: async () => undefined,
    env: { GOLFAPI_KEY: "GKEY-1", AWS_SECRET_ACCESS_KEY: "aws-sec", MY_TOKEN: "tok", PATH: "/usr/bin" },
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret: () => "SEKRET",
    runTool: (req) => { toolCalls.push(req); return toolResult(req); },
    spawnDetached: (req): SpawnHandle => {
      spawns.push(req);
      const out = argAfter(req.args, "--out-root");
      if (driver === "writes") {
        fs.mkdirSync(path.join(out, "state"), { recursive: true });
        fs.writeFileSync(path.join(out, "state", "run.json"), JSON.stringify(runFileJson({ host: "test-host", pid: 4300, startedAt: "2026-12-11T00:00:00.000000+00:00", toRun: [] })));
        alive.add(4300);
      }
      return { onExit: (cb) => { if (driver === "fails") cb(1); }, unref: () => undefined };
    },
    ...over,
  };
}

const MODEL = (): string => path.join(base, "Train", "models", "m.pt");
type Paths = { out: string; wl: string; db: string };
function setup(launchOver: Record<string, unknown> | ((p: Paths) => Record<string, unknown>) = {}): void {
  base = fs.realpathSync(tempRoot());
  root = path.join(base, "runs");
  realRoot = root;
  const scriptDir = path.join(base, "Train", "segformer_green", "golfapi_pipeline", "golfapi");
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(base, "bin"), { recursive: true });
  fs.mkdirSync(path.join(base, "db"));
  fs.mkdirSync(path.dirname(MODEL()), { recursive: true });
  fs.writeFileSync(MODEL(), "m");
  fs.writeFileSync(path.join(scriptDir, "batch_us.py"), "# x");
  fs.writeFileSync(path.join(scriptDir, "worklist_tool.py"), "# tool");
  fs.writeFileSync(path.join(base, "bin", "python"), "");
  const wl = path.join(base, "worklist-file.csv");
  fs.writeFileSync(wl, "key,golfapi_id\n");
  const launch = {
    python: path.join(base, "bin", "python"), script: path.join(scriptDir, "batch_us.py"), cwd: path.join(base, "Train"),
    argv: ["--out-root", path.join(root, TEMPLATE), "--worklist", wl, "--db-dir", path.join(base, "db"), "--workers", "2", "--limit", "3", "--stages", "seed,generate", "--timeout-min", "45", "--", "--read-stats", "--green-model", MODEL()],
    env: { CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "2022" }, secretEnv: [],
    ...(typeof launchOver === "function" ? launchOver({ out: path.join(root, TEMPLATE), wl, db: path.join(base, "db") }) : launchOver),
  };
  makeRun(root, TEMPLATE, { run: runFileJson({ host: "test-host", pid: 4242, startedAt: T_STARTED, toRun: [K1], control: { version: 1 }, launch, optionalStages: ["cutout"], defaultStages: ["seed", "generate"] }), ledger: [ledgerRow(K1)] });
}

beforeEach(() => {
  resetPipelineCaches();
  alive = new Set();
  toolCalls = [];
  spawns = [];
  driver = "writes";
  toolResult = makingTool;
  setup();
});

const input = (over: Record<string, unknown> = {}) => ({ template: TEMPLATE, name: "new1", folder: "grp", workers: 4, upload: false, removeLocal: false, ...over }) as { template: string; name: string; folder: string; workers: number; upload: boolean; removeLocal: boolean };
const plan = (over: Record<string, unknown> = {}, o: ServerOpts = opts()) => planNewRun(root, input(over), o);
const okPlan = (over: Record<string, unknown> = {}) => {
  const p = plan(over);
  if (!p.ok) throw new Error(`plan refused: ${p.error}`);
  return p.plan;
};
const create = async (over: Record<string, unknown> = {}, o: ServerOpts = opts(), token?: string) =>
  createNewRun(root, { ...input(over), token: token ?? okPlan(over).token }, o);
/** An answer must carry no path, command text, secret or environment value. */
const clean = (v: unknown): boolean => {
  const text = JSON.stringify(v);
  return ![base, "--out-root", "--worklist", "--db-dir", "python", "batch_us", "worklist_tool", "SEKRET", "GKEY", "aws-sec", "CD_UPLOAD", "/Users/"].some((bad) => text.includes(bad));
};
const tree = (dir: string): string[] => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).map((e) => path.join(e.parentPath, e.name)).sort();

describe("planNewRun", () => {
  it("answers with the checked values only", () => {
    const p = okPlan();
    expect(p).toEqual({
      ok: true, run: "grp/new1", steps: ["seed", "generate"], workers: 4, timeoutMin: 45, pictureYear: "2022", notCopied: ["limit"],
      freeGiB: expect.any(Number), retry: false, upload: { on: false, removeLocal: false }, token: newRunToken(TEMPLATE, T_STARTED, JSON.parse(JSON.stringify(readLaunch())), "grp/new1", 4, false, false),
    });
  });
  it("no folder: the id is the name", () => expect(okPlan({ folder: "" }).run).toBe("new1"));
  it("contains no path, no command text and no model path", () => {
    const text = JSON.stringify(okPlan());
    for (const bad of [base, fs.realpathSync(base), root, "models", "m.pt", "--out-root", "--worklist", "batch_us", "python", "worklist-", "private"]) expect(text).not.toContain(bad);
  });
  it("writes nothing and starts nothing", () => {
    const before = tree(base);
    okPlan();
    expect(tree(base)).toEqual(before);
    expect(toolCalls).toHaveLength(0);
    expect(spawns).toHaveLength(0);
  });
  it("the template may be running", () => {
    alive.add(4242);
    expect(listRuns(root, opts()).find((r) => r.id === TEMPLATE)?.live).toBe(true);
    expect(plan().ok).toBe(true);
  });
  it("a template that is not listed: 404", () => expect(plan({ template: "grp/none" })).toMatchObject({ ok: false, status: 404 }));
  it("a template whose record fails the launch check gets the fixed sentence", () => {
    setup((p) => ({ argv: ["--out-root", p.out, "--push-root=/x"] }));
    expect(plan()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("uploads with settings given in the terminal"), detail: null });
    makeRun(root, "grp/old", { run: runFileJson({ host: "test-host", pid: 1, toRun: [K1] }) });
    resetPipelineCaches();
    expect(plan({ template: "grp/old" })).toMatchObject({ ok: false, status: 409, error: NO_TEMPLATE });
    expect(templateUsable(root, "grp/old", opts())).toBe(false);
  });
  it("templateUsable is true for a valid record", () => expect(templateUsable(root, TEMPLATE, opts())).toBe(true));

  it.each([
    ["name", "a/b"], ["name", ".."], ["name", "a..b"], ["name", ""], ["name", "x".repeat(65)], ["name", "State"], ["name", "private"], ["name", "logs"], ["name", "-x"],
    ["folder", "runs"], ["folder", "Private"], ["folder", "../x"], ["folder", "a/b"], ["folder", "x".repeat(65)],
  ])("refuses %s %j with a plain sentence (400)", (field, v) => {
    const r = plan({ [field]: v });
    expect(r).toMatchObject({ ok: false, status: 400, detail: null });
    expect(JSON.stringify(r)).not.toContain(String(v).length > 3 ? String(v) : "\u0001");
  });
  it.each([0, 17, 1.5, "3", -2])("refuses workers %j (400)", (w) => expect(plan({ workers: w })).toMatchObject({ ok: false, status: 400 }));

  describe("folders and targets", () => {
    it("a folder name with a slash is refused by the name rule (400)", () => expect(plan({ folder: "grp/a" })).toMatchObject({ ok: false, status: 400 }));
    it("refuses a folder that is itself a run folder (the run-folder rule, 409)", () => {
      makeRun(root, "solo", { run: runFileJson({ toRun: [] }) });
      expect(plan({ folder: "solo" })).toMatchObject({ ok: false, status: 409, error: "A run cannot be made inside another run." });
    });
    it("a folder that does not exist yet is fine", () => expect(okPlan({ folder: "fresh" }).retry).toBe(false));
    it("refuses a new run folder that exists", () => {
      fs.mkdirSync(path.join(root, "grp", "taken"));
      expect(plan({ name: "taken" })).toMatchObject({ ok: false, status: 409 });
    });
    it("refuses an existing run", () => expect(plan({ name: "a" })).toMatchObject({ ok: false, status: 409 }));
    it("with no folder, refuses a name that is a group folder", () => expect(plan({ folder: "", name: "grp" })).toMatchObject({ ok: false, status: 409 }));
    it("refuses a new run folder that is a link", () => {
      fs.mkdirSync(path.join(base, "elsewhere"));
      fs.symlinkSync(path.join(base, "elsewhere"), path.join(root, "grp", "lnk"));
      expect(plan({ name: "lnk" })).toMatchObject({ ok: false, status: 409 });
    });
    it("refuses a folder that is a link", () => {
      fs.mkdirSync(path.join(base, "elsewhere"));
      fs.symlinkSync(path.join(base, "elsewhere"), path.join(root, "lnkgrp"));
      expect(plan({ folder: "lnkgrp" })).toMatchObject({ ok: false, status: 409 });
    });
    it("refuses a private folder that is a link", () => {
      fs.mkdirSync(path.join(base, "elsewhere"));
      fs.symlinkSync(path.join(base, "elsewhere"), path.join(root, "grp", "private"));
      expect(plan()).toMatchObject({ ok: false, status: 409 });
    });
    it("refuses a work list name that is a link", () => {
      fs.mkdirSync(path.join(root, "grp", "private"));
      fs.symlinkSync(path.join(base, "worklist-file.csv"), path.join(root, "grp", "private", "worklist-new1.csv"));
      expect(plan()).toMatchObject({ ok: false, status: 409 });
    });
    let seq = 0;
    const OLD_S = (NOW - 3_600_000) / 1000;
    const age = (file: string, plusS = 0): void => fs.utimesSync(file, OLD_S + plusS, OLD_S + plusS);
    /** A leftover of a console start long ago: driver log older than lock.json and model-weights.json. Returns its name. */
    const leftover = (extra: (dir: string) => void = () => undefined, o: { log?: boolean; old?: boolean } = {}): string => {
      const name = `lo${seq++}`;
      const dir = path.join(root, "grp", name);
      fs.mkdirSync(path.join(dir, "state", "control"), { recursive: true });
      const log = path.join(dir, "state", "control", "driver.1.log");
      if (o.log !== false) fs.writeFileSync(log, "x");
      fs.writeFileSync(path.join(dir, "state", "lock.json"), "{}");
      if (o.old !== false) {
        if (o.log !== false) age(log);
        age(path.join(dir, "state", "lock.json"), 5);
      }
      extra(dir);
      return name;
    };
    it("accepts a leftover of a failed create and says retry", () => {
      expect(okPlan({ name: leftover() }).retry).toBe(true);
    });
    it("accepts a leftover that is only state/control", () => {
      fs.mkdirSync(path.join(root, "grp", "only", "state", "control"), { recursive: true });
      expect(okPlan({ name: "only" }).retry).toBe(true);
    });
    it("refuses a leftover with run.json", () => {
      expect(plan({ name: leftover((d) => fs.writeFileSync(path.join(d, "state", "run.json"), "{}")) })).toMatchObject({ ok: false, status: 409 });
    });
    it("refuses a leftover with a ledger, another file in state, another folder, or a folder inside control", () => {
      for (const add of [
        (d: string) => fs.writeFileSync(path.join(d, "state", "ledger.jsonl"), ""),
        (d: string) => fs.writeFileSync(path.join(d, "state", "other.txt"), ""),
        (d: string) => fs.mkdirSync(path.join(d, "runs")),
        (d: string) => fs.mkdirSync(path.join(d, "state", "control", "sub")),
        (d: string) => fs.symlinkSync(path.join(base, "worklist-file.csv"), path.join(d, "state", "control", "lnk")),
      ]) {
        expect(plan({ name: leftover(add) }), String(add)).toMatchObject({ ok: false, status: 409 });
      }
    });
    it("refuses a leftover whose lock.json is a link", () => {
      const name = leftover((d) => {
        fs.unlinkSync(path.join(d, "state", "lock.json"));
        fs.symlinkSync(path.join(base, "worklist-file.csv"), path.join(d, "state", "lock.json"));
      });
      expect(plan({ name })).toMatchObject({ ok: false, status: 409 });
    });
    it("B1: refuses a leftover whose lock is held by a live driver", () => {
      const name = leftover((d) => fs.writeFileSync(path.join(d, "state", "lock.json"), JSON.stringify({ pid: 4500, host: "test-host" })));
      alive.add(4500);
      expect(plan({ name })).toMatchObject({ ok: false, status: 409, error: STILL_STARTING });
    });
    it("B1: refuses a leftover while a start may still be in progress (a driver log younger than 2 minutes)", () => {
      const name = leftover((d) => fs.utimesSync(path.join(d, "state", "control", "driver.1.log"), (NOW - 30_000) / 1000, (NOW - 30_000) / 1000), { old: false });
      fs.utimesSync(path.join(root, "grp", name, "state", "lock.json"), (NOW - 20_000) / 1000, (NOW - 20_000) / 1000);
      expect(plan({ name })).toMatchObject({ ok: false, status: 409, error: STILL_STARTING });
    });
    it("B1: a log older than 2 minutes is fine", () => {
      const name = leftover((d) => fs.utimesSync(path.join(d, "state", "control", "driver.1.log"), (NOW - 130_000) / 1000, (NOW - 130_000) / 1000), { old: false });
      for (const f of ["lock.json"]) fs.utimesSync(path.join(root, "grp", name, "state", f), (NOW - 100_000) / 1000, (NOW - 100_000) / 1000);
      expect(okPlan({ name }).retry).toBe(true);
    });
    it("a folder that holds state/model-weights.json is never a leftover, with or without a driver log, old or new", () => {
      for (const log of [true, false]) {
        const name = leftover((d) => { fs.writeFileSync(path.join(d, "state", "model-weights.json"), "{}"); age(path.join(d, "state", "model-weights.json"), 50); }, { log });
        expect(plan({ name }), String(log)).toMatchObject({ ok: false, status: 409, error: "A run or folder with that name already exists." });
      }
    });
    it("a folder X that holds a state entry (even only state/) is never the parent of another run", () => {
      fs.mkdirSync(path.join(root, "half", "state"), { recursive: true });
      expect(plan({ folder: "half" })).toMatchObject({ ok: false, status: 409, error: "A run cannot be made inside another run." });
      fs.mkdirSync(path.join(root, "half2"));
      fs.writeFileSync(path.join(root, "half2", "state"), "x");
      expect(plan({ folder: "half2" })).toMatchObject({ ok: false, status: 409 });
    });
    it("B2: lock.json with no driver log is refused (planted)", () => {
      expect(plan({ name: leftover(() => undefined, { log: false }) })).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already exists") });
      const only = (file: string) => {
        const name = `lo${seq++}`;
        fs.mkdirSync(path.join(root, "grp", name, "state", "control"), { recursive: true });
        fs.writeFileSync(path.join(root, "grp", name, "state", file), "{}");
        age(path.join(root, "grp", name, "state", file));
        return name;
      };
      expect(plan({ name: only("lock.json") })).toMatchObject({ ok: false, status: 409 });
    });
    it("B2: a file older than the oldest driver log was planted before the start: refused", () => {
      const name = leftover((d) => age(path.join(d, "state", "lock.json"), -100));
      expect(plan({ name })).toMatchObject({ ok: false, status: 409 });
    });
    it("B3: .DS_Store in the run folder, state/ and control/ is ignored", () => {
      const name = leftover((d) => {
        fs.writeFileSync(path.join(d, ".DS_Store"), "");
        fs.writeFileSync(path.join(d, "state", ".DS_Store"), "");
        fs.writeFileSync(path.join(d, "state", "control", ".DS_Store"), "");
      });
      expect(okPlan({ name }).retry).toBe(true);
    });
  });

  describe("the template (G)", () => {
    const withArgv = (extra: string[]): void =>
      setup((p) => ({ argv: ["--out-root", p.out, "--worklist", p.wl, "--db-dir", p.db, "--stages", "seed", ...extra] }));
    it("a template whose work list changed after its start is accepted", () => {
      fs.writeFileSync(path.join(base, "worklist-file.csv"), "key,golfapi_id\nA,1\nB,2\n");
      resetPipelineCaches();
      expect(plan().ok).toBe(true);
      expect(templateUsable(root, TEMPLATE, opts())).toBe(true);
    });
    it("a template without --db-dir is refused: Add courses could not work with the copy", () => {
      setup((p) => ({ argv: ["--out-root", p.out, "--worklist", p.wl, "--stages", "seed"] }));
      expect(plan()).toMatchObject({ ok: false, status: 409, error: ADD_UNUSABLE, detail: null });
      expect(templateUsable(root, TEMPLATE, opts())).toBe(false);
    });
    it.each(["--id-col", "--key-col", "--class-col", "--shard-col"])("a template with own column flags (%s) is refused", (flag) => {
      withArgv([flag, "colx"]);
      expect(plan()).toMatchObject({ ok: false, status: 409, error: ADD_UNUSABLE });
      expect(templateUsable(root, TEMPLATE, opts())).toBe(false);
    });
  });

  describe("the root form (F)", () => {
    it("refuses a runs root that points through a link (plan and create); nothing is made", async () => {
      const link = path.join(base, "runs-link");
      fs.symlinkSync(root, link);
      expect(planNewRun(link, input(), opts())).toMatchObject({ ok: false, status: 409, error: ROOT_LINKED, detail: null });
      expect(await createNewRun(link, { ...input(), token: "a".repeat(64) }, opts())).toMatchObject({ ok: false, status: 409, error: ROOT_LINKED });
      expect(toolCalls).toHaveLength(0);
      expect(spawns).toHaveLength(0);
      expect(fs.existsSync(path.join(root, "grp", "new1"))).toBe(false);
      expect(fs.existsSync(path.join(root, "grp", "private"))).toBe(false);
    });
  });
});

function readLaunch(): unknown {
  return JSON.parse(fs.readFileSync(path.join(root, TEMPLATE, "state", "run.json"), "utf8")).launch;
}

describe("createNewRun", () => {
  it("makes the list, state/control, starts the driver with the composed start and answers the run id", async () => {
    const out = await create();
    expect(out).toEqual({ ok: true, run: "grp/new1" });
    const runDir = path.join(realRoot, "grp", "new1");
    const list = path.join(realRoot, "grp", "private", "worklist-new1.csv");
    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0].command).toBe(path.join(base, "bin", "python"));
    expect(toolCalls[0].args).toEqual(["-B", "-u", path.join(fs.realpathSync(base), "Train", "segformer_green", "golfapi_pipeline", "golfapi", "worklist_tool.py"), "create", "--worklist", list]);
    expect(Object.keys(toolCalls[0].options.env).filter((n) => /AWS|SECRET|TOKEN|KEY/.test(n))).toEqual([]);
    expect(fs.statSync(path.join(runDir, "state", "control")).isDirectory()).toBe(true);
    expect(spawns).toHaveLength(1);
    const s = spawns[0];
    expect(s.command).toBe("/usr/bin/caffeinate");
    expect(s.args.slice(0, 2)).toEqual(["-i", path.join(base, "bin", "python")]);
    const driverArgs = s.args.slice(4);
    expect(driverArgs).toEqual(["--out-root", runDir, "--worklist", list, "--db-dir", path.join(base, "db"), "--workers", "4", "--stages", "seed,generate", "--timeout-min", "45", "--", "--read-stats", "--green-model", MODEL()]);
    expect(s.options.detached).toBe(true);
    expect(s.options.env.CD_UPLOAD).toBe("none");
    expect(s.options.env.CLOUD_SOURCES_NAIP_YEAR).toBe("2022");
    expect(s.options.env.MY_TOKEN).toBeUndefined();
    expect(s.options.env.GOLFAPI_KEY).toBeUndefined();
    expect(fs.readdirSync(path.join(runDir, "state", "control")).some((n) => /^driver\..*\.log$/.test(n))).toBe(true);
    expect(listRuns(root, opts()).some((r) => r.id === "grp/new1")).toBe(true);
  });
  it("a retry over a leftover works and keeps what was there", async () => {
    fs.mkdirSync(path.join(root, "grp", "new1", "state", "control"), { recursive: true });
    fs.writeFileSync(path.join(root, "grp", "new1", "state", "control", "driver.old.log"), "old");
    fs.utimesSync(path.join(root, "grp", "new1", "state", "control", "driver.old.log"), (NOW - 3_600_000) / 1000, (NOW - 3_600_000) / 1000);
    expect(await create()).toEqual({ ok: true, run: "grp/new1" });
    expect(fs.existsSync(path.join(root, "grp", "new1", "state", "control", "driver.old.log"))).toBe(true);
  });
  it("refuses a stale token and runs nothing", async () => {
    const token = okPlan().token;
    for (const over of [{ workers: 5 }, { name: "new2" }, { folder: "other" }]) {
      expect(await create(over, opts(), token)).toMatchObject({ ok: false, status: 409, error: STALE_CHECK });
    }
    expect(await createNewRun(root, { ...input(), token: "a".repeat(64) }, opts())).toMatchObject({ ok: false, error: STALE_CHECK });
    // the template was started again after the check
    const run = JSON.parse(fs.readFileSync(path.join(root, TEMPLATE, "state", "run.json"), "utf8"));
    fs.writeFileSync(path.join(root, TEMPLATE, "state", "run.json"), JSON.stringify({ ...run, startedAt: "2026-12-12T00:00:00.000000+00:00" }));
    resetPipelineCaches();
    expect(await createNewRun(root, { ...input(), token }, opts())).toMatchObject({ ok: false, error: STALE_CHECK });
    expect(toolCalls).toHaveLength(0);
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(path.join(root, "grp", "new1"))).toBe(false);
  });
  it("tool: an older tool without create (exit 2, invalid choice) says too old; nothing is started", async () => {
    toolResult = async () => res({ code: 2, stderr: "usage: worklist_tool\nworklist_tool: error: argument cmd: invalid choice: 'create' (/Users/x)\n" });
    expect(await create()).toMatchObject({ ok: false, status: 409, error: TOO_OLD, detail: null });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(path.join(root, "grp", "new1"))).toBe(false);
  });
  it("tool: not empty", async () => {
    toolResult = async () => res({ code: 2, stderr: "worklist_tool refused: work list already exists and is not empty\n" });
    expect(await create()).toMatchObject({ ok: false, status: 409, error: NOT_EMPTY });
    expect(spawns).toHaveLength(0);
  });
  it("tool: path refusals, other exits, timeouts and unreadable answers give the failure sentence, never the tool's text", async () => {
    for (const r of [
      res({ code: 2, stderr: "worklist_tool refused: work list path must not be a link /secret/path\n" }), res({ code: 2, stderr: "worklist_tool refused: work list path must be absolute and end in .csv" }),
      res({ code: 1, stderr: "Traceback /secret/path" }), res({ timedOut: true, code: null }), res({ stdout: "oops /secret/path" }),
    ]) {
      toolResult = async () => r;
      const out = await create();
      expect(out).toMatchObject({ ok: false, error: TOOL_FAILED, detail: null });
      expect(clean(out)).toBe(true);
      expect(JSON.stringify(out)).not.toContain("secret");
    }
    expect(spawns).toHaveLength(0);
  });
  it("A: a slow start is not a failure; a leftover remains; a retry right away is refused, a retry later is accepted", async () => {
    driver = "silent";
    const out = await create();
    expect(out).toMatchObject({ ok: true, run: "grp/new1", note: expect.stringContaining("Still starting") });
    expect(clean(out)).toBe(true);
    expect(fs.existsSync(path.join(root, "grp", "new1", "state", "control"))).toBe(true);
    expect(fs.existsSync(path.join(root, "grp", "new1", "state", "run.json"))).toBe(false);
    driver = "writes";
    expect(plan()).toMatchObject({ ok: false, status: 409, error: STILL_STARTING });
    const logDir = path.join(root, "grp", "new1", "state", "control");
    for (const n of fs.readdirSync(logDir)) fs.utimesSync(path.join(logDir, n), (NOW - 3_600_000) / 1000, (NOW - 3_600_000) / 1000);
    expect(okPlan().retry).toBe(true);
    expect(await create({}, opts({ now: () => NOW + 5000 }))).toEqual({ ok: true, run: "grp/new1" });
  });
  it("D: a tool that reused an existing list is refused unless the run folder is a leftover", async () => {
    toolResult = async (req) => {
      await makingTool(req);
      return res({ stdout: JSON.stringify({ created: false, reused: true, rows: 0 }) + "\n" });
    };
    expect(await create()).toMatchObject({ ok: false, status: 409, error: LIST_EXISTS });
    expect(spawns).toHaveLength(0);
    fs.mkdirSync(path.join(root, "grp", "again", "state", "control"), { recursive: true });
    expect(await create({ name: "again" })).toEqual({ ok: true, run: "grp/again" });
  });
  it("C: the place checks run again after the tool call", async () => {
    toolResult = async (req) => {
      const out = await makingTool(req);
      fs.mkdirSync(path.join(root, "grp", "new1"), { recursive: true });
      fs.writeFileSync(path.join(root, "grp", "new1", "planted.txt"), "x");
      return out;
    };
    expect(await create()).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("already exists") });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(path.join(root, "grp", "new1", "state"))).toBe(false);
  });
  it("an error thrown inside a create releases the one-at-a-time guard", async () => {
    driver = "silent";
    const boom = opts({ sleep: async () => { throw new Error("boom"); } });
    await expect(create({}, boom)).rejects.toThrow("boom");
    driver = "writes";
    expect(await create({ name: "after" })).toEqual({ ok: true, run: "grp/after" });
  });
  it.each([
    ["a repeated --out-root", (o: string, w: string, d: string) => ["--out-root", o, "--out-root", o, "--worklist", w, "--db-dir", d, "--stages", "seed"]],
    ["--out-root=… pointing elsewhere", (_o: string, w: string, d: string) => ["--out-root=/somewhere/else", "--worklist", w, "--db-dir", d, "--stages", "seed"]],
    ["--worklist after --", (o: string, w: string, d: string) => ["--out-root", o, "--db-dir", d, "--stages", "seed", "--", "--worklist", w]],
    ["a value that starts with --", (o: string, w: string, d: string) => ["--out-root", o, "--worklist", w, "--db-dir", d, "--workers", "--out-root", "/x"]],
  ])("a hostile template (%s) is refused: nothing spawned, nothing made", async (_n, argv) => {
    setup((p) => ({ argv: argv(p.out, p.wl, p.db) }));
    const out = await createNewRun(root, { ...input(), token: "a".repeat(64) }, opts());
    expect(out).toMatchObject({ ok: false, status: 409, detail: null });
    expect(JSON.stringify(out)).not.toMatch(/\/|SEKRET/); // a refusal may name a setting, never a value or a path
    expect(toolCalls).toHaveLength(0);
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(path.join(root, "grp", "new1"))).toBe(false);
    expect(fs.existsSync(path.join(root, "grp", "private"))).toBe(false);
  });
  it("no create failure answer carries a path, a command word or an environment value", async () => {
    const outs: unknown[] = [];
    for (const r of [res({ code: 2, stderr: "usage invalid choice /Users/x" }), res({ code: 1, stderr: "Traceback /Users/x" }), res({ timedOut: true, code: null })]) {
      toolResult = async () => r;
      outs.push(await create());
    }
    toolResult = makingTool;
    driver = "fails";
    outs.push(await create({ name: "bad1" }));
    outs.push(await createNewRun(root, { ...input(), token: "b".repeat(64) }, opts()));
    outs.push(planNewRun(root, input({ name: "a/b" }), opts()));
    for (const o of outs) expect(clean(o), JSON.stringify(o)).toBe(true);
  });
  it("the driver ends with an error: the log's refusal or the fixed sentence", async () => {
    driver = "fails";
    const out = await create();
    expect(out).toMatchObject({ ok: false, status: 500, detail: null });
    expect(JSON.stringify(out)).not.toContain(base);
  });
  it("refuses a second create while one is in flight", async () => {
    let release: (r: PlanResult) => void = () => undefined;
    toolResult = (req) => new Promise<PlanResult>((resolve) => { release = (r) => void makingTool(req).then(() => resolve(r)); });
    const token = okPlan().token;
    const first = createNewRun(root, { ...input(), token }, opts());
    const second = await createNewRun(root, { ...input({ name: "new2" }), token: okPlan({ name: "new2" }).token }, opts());
    expect(second).toMatchObject({ ok: false, status: 409 });
    release(res({ stdout: GOOD }));
    toolResult = makingTool;
    expect(await first).toEqual({ ok: true, run: "grp/new1" });
    expect(await create({ name: "new3" })).toEqual({ ok: true, run: "grp/new3" });
  });
  it("deletes nothing", async () => {
    const before = tree(base);
    driver = "silent";
    await create();
    const after = new Set(tree(base));
    for (const p of before) expect(after.has(p), p).toBe(true);
  });
});

describe("new run with upload", () => {
  const ROOT_MARK = "s3://MARKBUCKET-9f3a/MARKPREFIX-77b";
  const upEnv = (over: Record<string, string> = {}): Record<string, string> => ({ PATH: "/usr/bin", PLAYBOOK_PUSH_ROOT: ROOT_MARK, PLAYBOOK_PUSH_STORAGE_CLASS: "STANDARD", ...over });
  const withEnv = (env: Record<string, string>): ServerOpts => opts({ env });
  const driverPart = (args: string[]): string[] => args.slice(0, args.indexOf("--"));

  it("the plan says what the form chose, and the token binds both choices", () => {
    const o = withEnv(upEnv());
    const a = planNewRun(root, input({ upload: true }), o);
    const b = planNewRun(root, input({ upload: true, removeLocal: true }), o);
    const c = planNewRun(root, input(), o);
    if (!a.ok || !b.ok || !c.ok) throw new Error("plan refused");
    expect(a.plan.upload).toEqual({ on: true, removeLocal: false });
    expect(b.plan.upload).toEqual({ on: true, removeLocal: true });
    expect(c.plan.upload).toEqual({ on: false, removeLocal: false });
    expect(new Set([a.plan.token, b.plan.token, c.plan.token]).size).toBe(3);
  });
  it("a check made with one choice cannot create a run with another", async () => {
    const o = withEnv(upEnv());
    const a = planNewRun(root, input({ upload: true }), o);
    if (!a.ok) throw new Error("plan refused");
    expect(await createNewRun(root, { ...input({ upload: true, removeLocal: true }), token: a.plan.token }, o)).toMatchObject({ ok: false, status: 409, error: STALE_CHECK });
    expect(await createNewRun(root, { ...input({ upload: false }), token: a.plan.token }, o)).toMatchObject({ ok: false, status: 409, error: STALE_CHECK });
    expect(spawns).toHaveLength(0);
    expect(toolCalls).toHaveLength(0);
  });
  it("removing local files without the upload is a 400", () => {
    expect(planNewRun(root, input({ removeLocal: true }), withEnv(upEnv()))).toMatchObject({ ok: false, status: 400, error: "This start removes local files without an upload." });
  });
  it("upload chosen but the console has no root: 409 with the fixed sentence, plan and create", async () => {
    const o = withEnv({ PATH: "/usr/bin" });
    const s = "This run uploads finished courses, and upload is not set up on this console. Set PLAYBOOK_PUSH_ROOT where the console is started.";
    expect(planNewRun(root, input({ upload: true }), o)).toMatchObject({ ok: false, status: 409, error: s });
    expect(await createNewRun(root, { ...input({ upload: true }), token: "a".repeat(64) }, o)).toMatchObject({ ok: false, status: 409, error: s });
    expect(spawns).toHaveLength(0);
  });
  it("create starts the driver with the bare flags before the separator and the root in its environment only", async () => {
    const o = withEnv(upEnv());
    const r = await createNewRun(root, { ...input({ upload: true, removeLocal: true }), token: (planNewRun(root, input({ upload: true, removeLocal: true }), o) as { plan: { token: string } }).plan.token }, o);
    expect(r).toMatchObject({ ok: true });
    const head = driverPart(spawns[0].args);
    expect(head).toEqual(expect.arrayContaining(["--push-root", "--delete-local-after-push"]));
    expect(spawns[0].args).not.toContain(ROOT_MARK);
    expect(spawns[0].options.env).toMatchObject({ PLAYBOOK_PUSH_ROOT: ROOT_MARK, PLAYBOOK_PUSH_STORAGE_CLASS: "STANDARD" });
    expect(JSON.stringify(r)).not.toContain("MARK");
  });
  it("without upload the driver gets no root even when the console has one, and the template's own flags do not carry over", async () => {
    const o = withEnv(upEnv());
    const r = await createNewRun(root, { ...input(), token: (planNewRun(root, input(), o) as { plan: { token: string } }).plan.token }, o);
    expect(r).toMatchObject({ ok: true });
    expect(spawns[0].args).not.toContain("--push-root");
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(spawns[0].options.env.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
  });
  it("the work list tool child never gets the root", async () => {
    const o = withEnv(upEnv());
    await createNewRun(root, { ...input({ upload: true }), token: (planNewRun(root, input({ upload: true }), o) as { plan: { token: string } }).plan.token }, o);
    expect(toolCalls).toHaveLength(1);
    expect(toolCalls[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(toolCalls[0].options.env.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
  });
  it("a template that itself uploads is a valid source, also when the console has no root: the form decides the upload", async () => {
    setup((p) => ({ argv: ["--out-root", p.out, "--worklist", p.wl, "--db-dir", p.db, "--stages", "seed", "--push-root", "--delete-local-after-push"] }));
    expect(templateUsable(root, TEMPLATE, withEnv(upEnv()))).toBe(true);
    expect(templateUpload(root, TEMPLATE)).toEqual({ on: true, removeLocal: true });
    resetPipelineCaches();
    const bare = withEnv({ PATH: "/usr/bin" });
    expect(templateUsable(root, TEMPLATE, bare)).toBe(true);
    const p = planNewRun(root, input(), bare);
    expect(p).toMatchObject({ ok: true, plan: { upload: { on: false, removeLocal: false } } });
    const made = await createNewRun(root, { ...input(), token: p.ok ? p.plan.token : "" }, bare);
    expect(made).toMatchObject({ ok: true });
    expect(spawns[0].args).not.toContain("--push-root");
    expect(planNewRun(root, input({ upload: true, name: "other2" }), bare)).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("upload is not set up on this console") });
  });
  it("a template that is otherwise broken is still refused without the root", () => {
    setup((p) => ({ argv: ["--out-root", p.out, "--push-root", "--workers", "99"] }));
    expect(templateUsable(root, TEMPLATE, withEnv({ PATH: "/usr/bin" }))).toBe(false);
  });
  it("templateUpload is off for a plain template, and uploadReady is only a boolean", () => {
    expect(templateUpload(root, TEMPLATE)).toEqual({ on: false, removeLocal: false });
    expect(uploadReady(withEnv(upEnv()))).toBe(true);
    expect(uploadReady(withEnv({ PATH: "/x", PLAYBOOK_PUSH_ROOT: "" }))).toBe(false);
    expect(uploadReady(withEnv({ PATH: "/x" }))).toBe(false);
  });
});
