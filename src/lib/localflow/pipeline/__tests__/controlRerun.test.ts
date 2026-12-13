import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resetPipelineCaches, loadCourseDetail, type ServerOpts } from "../server";
import { rerunToken } from "../control";
import { planRun, rerunPlan, rerunStart, startRun, type PlanRequest, type PlanResult, type SpawnRequest } from "../controlServer";
import { K1, K2, K3, T0, V1, makeRun, tempRoot, runFileJson, ledgerRow, marker, startTok } from "./helpers";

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
let loadSecret: ReturnType<typeof vi.fn<() => string | null>>;
let spawns: SpawnRequest[];
let plans: PlanRequest[];
let planResult: (req: PlanRequest) => PlanResult;
let launch: Record<string, unknown>;

const shaOf = (file: string): string => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const runPath = (): string => path.join(root, ID, "state", "run.json");
const readRunJson = (): Record<string, unknown> => JSON.parse(fs.readFileSync(runPath(), "utf8"));
const writeRunJson = (o: Record<string, unknown>): void => fs.writeFileSync(runPath(), JSON.stringify(o));
const at = (): string => String(readRunJson().startedAt);
const controlDir = (): string => path.join(root, ID, "state", "control");

const planJson = (over: Record<string, unknown> = {}, keys: string[] = [K1, K2]): string =>
  JSON.stringify({
    plan: 1, worklistSha256: shaOf(wl), rows: 10, inScope: 8, done: 3, skipped: 1, beyondLimit: 2,
    toRun: keys.map((key, i) => ({ key, club: i === 0 ? "Club A" : null, course: i === 0 ? "Links" : null, city: "Reno", state: "NV" })), ...over,
  }) + "\n";
const ok = (stdout: string): PlanResult => ({ code: 0, stdout, stderr: "", timedOut: false, overflow: false });

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: (p) => alive.has(p), killGroup: (p) => { if (!groups.has(p)) throw Object.assign(new Error("gone"), { code: "ESRCH" }); },
    now: () => clock, env: { GOLFAPI_KEY: GKEY, PATH: "/usr/bin" },
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret, sleep: async () => { clock += 250; },
    spawnDetached: (req) => {
      spawns.push(req);
      writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:31:00.000000+00:00", pid: 5555 });
      alive.add(5555);
      return { onExit: () => undefined, unref: () => undefined };
    },
    runPlan: (req) => { plans.push(req); return planResult(req); },
    ...over,
  };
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
    run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1, K2], control: { version: 1 }, launch, worklist: { path: wl, sha256: shaOf(wl) }, ...runOver }),
    ledger: [ledgerRow(K1, { started: T0, ended: T0, status: "failed", failureClass: "interrupted" }), ledgerRow(K3, { started: T0, ended: T0, status: "failed", failureClass: "timeout" })],
  });
  for (const k of [K1, K3]) fs.mkdirSync(path.join(root, ID, "runs", k), { recursive: true }); // a run again needs the course's local folder
}

beforeEach(() => {
  resetPipelineCaches();
  clock = NOW;
  alive = new Set();
  groups = new Set();
  loadSecret = vi.fn<() => string | null>(() => SECRET);
  spawns = [];
  plans = [];
  planResult = () => ok(planJson());
  setup();
});

const STAGES = "seed,generate,osmfill,qc";
const tok = (keys: string[], from: string, sha = shaOf(wl), startedAt = at()): string => rerunToken(sha, startedAt, keys, from, { on: false, removeLocal: false });
const REFUSED = (reason: string, code = 2) => ({ code, stdout: "", stderr: `batch_us refused: ${reason}\n`, timedOut: false, overflow: false });
const GENERIC = "The driver refused this. Nothing was started.";
/** A run whose recorded start has the rerun step list; `extra` goes into the driver part of the recorded argv (before the --). */
const rerunLaunch = (over: { env?: Record<string, string>; secretEnv?: string[]; extra?: string[] } = {}): void => {
  setup();
  const { extra = [], ...rest } = over;
  const argv = ["--out-root", path.join(root, ID), "--worklist", wl, "--db-dir", path.join(base, "db"), "--stages", STAGES, ...extra, "--", "--read-stats"];
  launch = { ...launch, argv, ...rest };
  writeRunJson({ ...readRunJson(), launch, stageOrder: ["seed", "generate", "osmfill", "qc"] });
};
const rerunLine = (over: Record<string, unknown> = {}, keys = [K1]): string => planJson({ rerun: { from: "osmfill", stages: ["osmfill", "qc"] }, pendingRerun: 0, ...over }, keys).replace(/"toRun":\[(.*)\]/, (_m, inner: string) => `"toRun":[${inner.replace(/\}/g, ',"rerunFrom":"osmfill"}')}]`);

beforeEach(() => {
  resetPipelineCaches();
  clock = NOW;
  alive = new Set();
  groups = new Set();
  loadSecret = vi.fn<() => string | null>(() => SECRET);
  spawns = [];
  plans = [];
  planResult = () => ok(rerunLine());
  rerunLaunch();
});

describe("rerunPlan / rerunStart refusals (nothing is spawned)", () => {
  const cases: [string, () => void, string[], string][] = [
    ["live driver", () => { alive.add(4242); }, [K1], "osmfill"],
    ["held lock", () => { fs.writeFileSync(path.join(root, ID, "state", "lock.json"), JSON.stringify({ pid: 999, host: "test-host" })); alive.add(999); }, [K1], "osmfill"],
    ["earlier course process", () => { makeRun(root, ID, { markers: { [K3]: marker(K3, { pid: 777 }) } }); groups.add(777); }, [K1], "osmfill"],
    ["upload on", () => rerunLaunch({ env: { CD_UPLOAD: "s3" } }), [K1], "osmfill"],
    ["a recorded --only-keys", () => rerunLaunch({ extra: ["--only-keys", K1] }), [K1], "osmfill"],
    ["a recorded --rerun-from", () => rerunLaunch({ extra: ["--rerun-from=qc"] }), [K1], "osmfill"],
    ["an abbreviated --only", () => rerunLaunch({ extra: ["--only", K1] }), [K1], "osmfill"],
    ["an abbreviated --rerun", () => rerunLaunch({ extra: ["--rerun", "qc"] }), [K1], "osmfill"],
    ["an abbreviated --pla", () => rerunLaunch({ extra: ["--pla"] }), [K1], "osmfill"],
    ["two -- separators", () => { rerunLaunch(); writeRunJson({ ...readRunJson(), launch: { ...launch, argv: [...(launch.argv as string[]), "--", "--read-stats"] } }); }, [K1], "osmfill"],
    ["a recorded --plan", () => rerunLaunch({ extra: ["--plan"] }), [K1], "osmfill"],
    ["bad key shape", () => undefined, ["../x"], "osmfill"],
    ["repeated key", () => undefined, [K1, K1], "osmfill"],
    ["no keys", () => undefined, [], "osmfill"],
    ["11 keys", () => undefined, Array.from({ length: 11 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`), "osmfill"],
    ["a key unknown to the run", () => undefined, [K2], "osmfill"],
    ["from not in the run's stages", () => undefined, [K1], "greens"],
    ["from = seed", () => undefined, [K1], "seed"],
    ["from = prefetch", () => undefined, [K1], "prefetch"],
  ];
  it.each(cases)("%s", async (_n, arrange, keys, from) => {
    arrange();
    const p = rerunPlan(root, ID, keys, from, opts());
    expect(p).toMatchObject({ ok: false });
    const s = await rerunStart(root, ID, keys, from, tok(keys, from), opts());
    expect(s).toMatchObject({ ok: false });
    expect([404, 409]).toContain((p as { status: number }).status);
    expect(plans).toHaveLength(0);
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  const CHANGED = "The work list changed after the preview. Open the preview again.";
  it("a token from a preview of course A is refused for course B or another step; nothing spawned", async () => {
    makeRun(root, ID, { ledger: [ledgerRow(K1), ledgerRow(K3)] });
    const p = rerunPlan(root, ID, [K1], "osmfill", opts());
    if (!p.ok || !p.plan.token) throw new Error("no token");
    expect(await rerunStart(root, ID, [K3], "qc", p.plan.token, opts())).toMatchObject({ ok: false, status: 409, error: CHANGED });
    expect(await rerunStart(root, ID, [K3], "osmfill", p.plan.token, opts())).toMatchObject({ ok: false, error: CHANGED });
    expect(await rerunStart(root, ID, [K1], "qc", p.plan.token, opts())).toMatchObject({ ok: false, error: CHANGED });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("the token of a preview starts the same keys in another order", async () => {
    makeRun(root, ID, { ledger: [ledgerRow(K1), ledgerRow(K3)] });
    planResult = () => ok(rerunLine({}, [K1, K3]));
    const p = rerunPlan(root, ID, [K3, K1], "osmfill", opts());
    if (!p.ok || !p.plan.token) throw new Error("no token");
    expect(await rerunStart(root, ID, [K1, K3], "osmfill", p.plan.token, opts())).toMatchObject({ ok: true });
    expect(spawns).toHaveLength(1);
  });
  it("a changed list or a changed startedAt is refused, nothing spawned", async () => {
    const old = tok([K1], "osmfill");
    fs.writeFileSync(wl, "key,golfapi_id\nchanged\n");
    resetPipelineCaches();
    expect(await rerunStart(root, ID, [K1], "osmfill", old, opts())).toMatchObject({ ok: false, status: 409, error: CHANGED });
    const t2 = tok([K1], "osmfill");
    writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:12:00.000000+00:00" });
    expect(await rerunStart(root, ID, [K1], "osmfill", t2, opts())).toMatchObject({ ok: false, status: 409 });
    expect(await rerunStart(root, ID, [K1], "osmfill", "c".repeat(64), opts())).toMatchObject({ ok: false });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("a double click spawns once", async () => {
    const t = tok([K1], "osmfill");
    const [a, b] = await Promise.all([rerunStart(root, ID, [K1], "osmfill", t, opts()), rerunStart(root, ID, [K1], "osmfill", t, opts())]);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(spawns).toHaveLength(1);
  });
  it("a run that is not listed", () => expect(rerunPlan(root, "grp/none", [K1], "osmfill", opts())).toMatchObject({ ok: false, status: 404 }));
});

describe("rerunPlan", () => {
  it("runs the checked python with the flags before the -- separator, no AWS, no secrets, no log", () => {
    rerunLaunch({ secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    const r = rerunPlan(root, ID, [K1], "osmfill", opts({ env: { GOLFAPI_KEY: GKEY, PATH: "/usr/bin", AWS_SECRET_ACCESS_KEY: "zzz" } }));
    expect(r).toMatchObject({ ok: true });
    expect(plans).toHaveLength(1);
    const p = plans[0];
    expect(p.command).toBe(path.join(base, "bin", "python"));
    expect(p.args.slice(0, 3)).toEqual(["-B", "-u", fs.realpathSync(String(launch.script))]);
    expect(p.args.slice(-7)).toEqual(["--plan", "--only-keys", K1, "--rerun-from", "osmfill", "--", "--read-stats"]);
    const env = JSON.stringify(p.options.env);
    expect(env).not.toContain("AWS_");
    expect(env).not.toContain(GKEY);
    expect(env).not.toContain(SECRET);
    expect(p.options.env.PYTHONDONTWRITEBYTECODE).toBe("1");
    expect(p.options).toMatchObject({ timeoutMs: 30_000, maxBuffer: 4 * 1024 * 1024 });
    expect(loadSecret).not.toHaveBeenCalled();
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("answers the plan with rerun, pendingRerun and the entry's rerunFrom", () => {
    planResult = () => ok(rerunLine({ pendingRerun: 3 }));
    const r = rerunPlan(root, ID, [K1], "osmfill", opts());
    if (!r.ok) throw new Error("refused");
    expect(r.plan).toMatchObject({ run: ID, sha: shaOf(wl), toRun: 1, pendingRerun: 3, rerun: { from: "osmfill", stages: ["osmfill", "qc"] }, shown: [{ key: K1, name: "Club A · Links", rerunFrom: "osmfill" }] });
  });
  it("hostile strings in the new fields, a vendor-id value from the id column, never reach the response", () => {
    fs.writeFileSync(wl, `key,golfapi_id\n${K1},${V1}\n`);
    resetPipelineCaches();
    const evil = `${V1}${"y".repeat(10_000)}\u202E`;
    planResult = () => ok(rerunLine({ rerun: { from: "osmfill", stages: [evil, V1, "qc"] }, pendingRerun: evil }).replace('"rerunFrom":"osmfill"', `"rerunFrom":${JSON.stringify(evil)}`));
    const r = rerunPlan(root, ID, [K1], "osmfill", opts());
    expect(r).toMatchObject({ ok: true });
    const text = JSON.stringify(r);
    expect(text).not.toContain(V1);
    expect(text).not.toContain("\u202E");
    expect(text.length).toBeLessThan(2000);
  });
  it("the answer carries a token over the fresh list hash, startedAt, the sorted keys and the step", () => {
    makeRun(root, ID, { ledger: [ledgerRow(K1), ledgerRow(K3)] });
    planResult = () => ok(rerunLine({}, [K1, K3]));
    const r = rerunPlan(root, ID, [K3, K1], "osmfill", opts());
    expect(r.ok && r.plan.token).toBe(tok([K1, K3], "osmfill"));
    expect(tok([K1], "osmfill")).not.toBe(tok([K1], "qc"));
  });
  it("a plan that answers for another step or another course is refused", () => {
    planResult = () => ok(rerunLine({ rerun: { from: "qc", stages: ["qc"] } }));
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: expect.stringContaining("cannot read") });
    planResult = () => ok(rerunLine({}, [K3]));
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: expect.stringContaining("cannot read") });
    planResult = () => ok(planJson({}, [K1]));
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false });
  });
  it("older driver code gets its own fixed sentence", () => {
    planResult = () => ({ code: 2, stdout: "", stderr: "batch_us.py: error: unrecognized arguments: --only-keys x", timedOut: false, overflow: false });
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: "The pipeline code on this Mac does not have Run again yet." });
  });
  it.each([
    ["on stderr", (l: string) => ({ code: 2, stdout: "", stderr: l, timedOut: false, overflow: false }), "batch_us refused: a course has not finished; start the list instead\n/secret/path FAKE-VENDOR-1\n", "Use Run the list"],
    ["on stdout", (l: string) => ({ code: 2, stdout: l, stderr: "", timedOut: false, overflow: false }), "batch_us refused: brand new reason /Users/x\n", "driver refused this"],
  ])("a driver refusal %s becomes a fixed text; the raw line is not in the response", (_n, mk, line, want) => {
    planResult = () => mk(line);
    const r = rerunPlan(root, ID, [K1], "osmfill", opts());
    expect(r).toMatchObject({ ok: false, status: 409, detail: null, error: expect.stringContaining(want) });
    const text = JSON.stringify(r);
    for (const raw of ["/secret/path", "FAKE-VENDOR-1", "/Users/x", "batch_us refused"]) expect(text).not.toContain(raw);
  });
  it("an unknown refusal reason gives the generic sentence", () => {
    planResult = () => ({ code: 2, stdout: "", stderr: "batch_us refused: zzz\n", timedOut: false, overflow: false });
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: GENERIC });
  });
});

describe("real driver refusals", () => {
  const FIXED: [string, string][] = [
    ["a course has not finished; start the list instead", "Use Run the list… instead"],
    ["that stage cannot start a run-again", "This step cannot be used for this run."],
    ["that stage is not in this run's stage list", "This step cannot be used for this run."],
    ["a key is not in the work list", "not in the run's list or cannot run"],
    ["a listed course cannot run (its class is not a run class)", "not in the run's list or cannot run"],
    ["a pending run-again needs a stage this start does not include", "See the runbook"],
    ["a run-again record cannot be read", "See the runbook"],
    ["a run-again record names an unknown stage", "See the runbook"],
    ["no keys were given", "Choose between 1 and 10"],
    ["a key is listed twice", "Choose between 1 and 10"],
  ];
  it.each(FIXED)("%s", (reason, want) => {
    planResult = () => REFUSED(reason);
    const r = rerunPlan(root, ID, [K1], "osmfill", opts());
    expect(r).toMatchObject({ ok: false, status: 409, error: expect.stringContaining(want) });
    expect(JSON.stringify(r)).not.toContain(reason);
  });
  it("an exit 1 separator line and a word-alike unknown reason are not matched by words", () => {
    planResult = () => ({ code: 1, stdout: "", stderr: "--only-keys must come before the -- separator; nothing was started\n", timedOut: false, overflow: false });
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: GENERIC });
    planResult = () => REFUSED("a course has not finished");
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, error: GENERIC });
  });
  it("the plain plan meets the pending run-again refusals too", () => {
    planResult = () => REFUSED("a run-again record cannot be read");
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, error: expect.stringContaining("See the runbook") });
  });
  it("the plain start meets them from its log", async () => {
    const out = opts({
      spawnDetached: (req) => {
        spawns.push(req);
        const f = fs.readdirSync(controlDir()).find((n) => n.startsWith("driver.")) as string;
        fs.appendFileSync(path.join(controlDir(), f), "batch_us refused: a pending run-again needs a stage this start does not include\n");
        return { onExit: (cb) => cb(2), unref: () => undefined };
      },
    });
    expect(await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), out)).toMatchObject({ ok: false, error: expect.stringContaining("See the runbook") });
  });
});

describe("rerunStart", () => {
  it("spawns exactly the recorded argv plus the two flags before --, with the start env rules", async () => {
    rerunLaunch({ secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    const env = { GOLFAPI_KEY: GKEY, PATH: "/usr/bin", AWS_SECRET_ACCESS_KEY: "zzz", OTHER_TOKEN: "t" };
    const r = await rerunStart(root, ID, [K1], "osmfill", tok([K1], "osmfill"), opts({ env }));
    expect(r).toMatchObject({ ok: true, phase: "running" });
    expect(spawns).toHaveLength(1);
    const s = spawns[0];
    const recorded = launch.argv as string[];
    const cut = recorded.indexOf("--");
    expect(s.command).toBe("/usr/bin/caffeinate");
    expect(s.args).toEqual(["-i", path.join(base, "bin", "python"), "-u", fs.realpathSync(String(launch.script)), ...recorded.slice(0, cut), "--only-keys", K1, "--rerun-from", "osmfill", ...recorded.slice(cut)]);
    expect(s.options).toMatchObject({ detached: true, cwd: fs.realpathSync(String(launch.cwd)) });
    expect(s.options.env.CD_UPLOAD).toBe("none");
    expect(s.options.env.GOLFAPI_KEY).toBe(GKEY);
    expect(s.options.env.PLAYBOOK_ID_SECRET).toBe(SECRET);
    expect(s.options.env.OTHER_TOKEN).toBeUndefined();
    expect(fs.readdirSync(controlDir()).some((f) => f.startsWith("driver."))).toBe(true);
    // the same environment a plain Start gives
    const rerunEnv = s.options.env;
    rerunLaunch({ secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    spawns = [];
    await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts({ env }));
    expect(rerunEnv).toEqual(spawns[0].options.env);
  });
  it("two keys are joined in one value", async () => {
    makeRun(root, ID, { ledger: [ledgerRow(K1), ledgerRow(K3)] });
    const r = await rerunStart(root, ID, [K1, K3], "qc", tok([K1, K3], "qc"), opts());
    expect(r).toMatchObject({ ok: true });
    expect(spawns[0].args).toContain(`${K1},${K3}`);
  });
  it("a driver refusal in the log becomes a fixed text; the raw line is not in the answer", async () => {
    const out = opts({
      spawnDetached: (req) => {
        spawns.push(req);
        const logFile = fs.readdirSync(controlDir()).find((f) => f.startsWith("driver.")) as string;
        fs.appendFileSync(path.join(controlDir(), logFile), "batch_us refused: FAKE-VENDOR-1 /secret\nbatch_us refused: a course has not finished; start the list instead\n");
        return { onExit: (cb) => cb(2), unref: () => undefined };
      },
    });
    const r = await rerunStart(root, ID, [K1], "osmfill", tok([K1], "osmfill"), out);
    expect(r).toMatchObject({ ok: false, status: 409, detail: null, error: expect.stringContaining("Use Run the list") });
    expect(JSON.stringify(r)).not.toContain("FAKE-VENDOR-1");
    expect(JSON.stringify(r)).not.toContain("/secret");
  });
});

describe("course detail offers Run again", () => {
  const stagesOf = (): unknown => {
    const r = loadCourseDetail(root, ID, K1, opts());
    if (!r.ok) throw new Error("no course");
    return r.course.rerun;
  };
  it("for a finished or failed course of a run that can start from the page: the run's stage list, never seed", () => {
    expect(stagesOf()).toBeNull(); // K1 is cut off (interrupted)
    makeRun(root, ID, { ledger: [ledgerRow(K1)], holes: { [K1]: ["01.json"] } }); // the course folder must exist: a finished course without one gets no run again
    expect(stagesOf()).toEqual({ stages: ["generate", "osmfill", "qc"] });
  });
  it("not while the driver is alive, the lock is held, or the start is blocked; and the launch is never in the answer", () => {
    makeRun(root, ID, { ledger: [ledgerRow(K1)], holes: { [K1]: ["01.json"] } }); // the course folder must exist: a finished course without one gets no run again
    alive.add(4242);
    expect(stagesOf()).toBeNull();
    alive.clear();
    expect(stagesOf()).not.toBeNull();
    rerunLaunch({ env: { CD_UPLOAD: "s3" } });
    makeRun(root, ID, { ledger: [ledgerRow(K1)], holes: { [K1]: ["01.json"] } }); // the course folder must exist: a finished course without one gets no run again
    expect(stagesOf()).toBeNull();
    const r = loadCourseDetail(root, ID, K1, opts());
    expect(JSON.stringify(r)).not.toContain("argv");
  });
});
