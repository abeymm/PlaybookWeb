import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildResumeSpec } from "../control";
import { parseRunFile } from "../runfile";
import { resetPipelineCaches, loadBoard, type ServerOpts } from "../server";
import { planRun, resumeRun, startRun, type PlanRequest, type PlanResult, type SpawnRequest } from "../controlServer";
import { K1, K2, K3, T0, V1, makeRun, tempRoot, runFileJson, ledgerRow, marker, startTok } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const SECRET = "SEKRET-VALUE-123456";
const GKEY = "GOLFKEY-VALUE-98765";
const ID = "grp/a";
const NO_PREVIEW = "The pipeline code on this Mac does not have the list preview yet.";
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

describe("planRun refusals (nothing is run)", () => {
  const refused = (r: unknown, status = 409) => expect(r).toMatchObject({ ok: false, status });
  it("a run that is not listed", () => refused(planRun(root, "grp/none", opts()), 404));
  it("a live driver", () => {
    alive.add(4242);
    refused(planRun(root, ID, opts()));
  });
  it("an earlier course process", () => {
    makeRun(root, ID, { markers: { [K1]: marker(K1, { pid: 777 }) } });
    groups.add(777);
    refused(planRun(root, ID, opts()));
  });
  it("a held lock", () => {
    fs.writeFileSync(path.join(root, ID, "state", "lock.json"), JSON.stringify({ pid: 999, host: "test-host" }));
    alive.add(999);
    refused(planRun(root, ID, opts()));
  });
  it("a start blocker, with its sentence", () => {
    setup({}, { argv: ["--out-root", path.join(root, ID), "--worklist", wl, "--push-root=/x"] });
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("uploads with settings given in the terminal") });
  });
  it("a missing work list", () => {
    fs.renameSync(wl, wl + ".moved");
    refused(planRun(root, ID, opts()));
  });
  it("none of the refusals ran the driver or wrote a log", () => {
    alive.add(4242);
    planRun(root, ID, opts());
    expect(plans).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
});

describe("planRun", () => {
  it("runs the checked python directly with --plan, no secrets, no log file", () => {
    setup({}, { secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: true });
    expect(plans).toHaveLength(1);
    const p = plans[0];
    expect(p.command).toBe(path.join(base, "bin", "python"));
    expect(p.args.slice(0, 3)).toEqual(["-B", "-u", fs.realpathSync(String(launch.script))]);
    expect(p.args.slice(-3)).toEqual(["--plan", "--", "--read-stats"]);
    expect(p.options).toMatchObject({ cwd: fs.realpathSync(String(launch.cwd)), timeoutMs: 30_000, maxBuffer: 4 * 1024 * 1024 });
    expect(p.options.env.CD_UPLOAD).toBe("none");
    expect(JSON.stringify(p.options.env)).not.toContain(GKEY);
    expect(JSON.stringify(p.options.env)).not.toContain(SECRET);
    expect(loadSecret).not.toHaveBeenCalled();
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("labels the courses and counts them from the ledger", () => {
    planResult = () => ok(planJson({}, [K1, K2, K3]));
    const r = planRun(root, ID, opts());
    if (!r.ok) throw new Error("refused");
    expect(r.plan).toMatchObject({ run: ID, sha: shaOf(wl), rows: 10, inScope: 8, done: 3, skipped: 1, beyondLimit: 2, toRun: 3, counts: { fresh: 1, failedBefore: 1, cutOff: 1 } });
    expect(r.plan.shown).toEqual([
      { key: K1, name: "Club A · Links", place: "Reno, NV", last: "cut-off" },
      { key: K2, name: null, place: "Reno, NV", last: "new" },
      { key: K3, name: null, place: "Reno, NV", last: "failed" },
    ]);
  });
  it("a leftover marker reads cut-off", () => {
    makeRun(root, ID, { markers: { [K2]: marker(K2, { pid: null }) } });
    const r = planRun(root, ID, opts());
    expect(r.ok && r.plan.shown[1].last).toBe("cut-off");
  });
  it("shows the first 200 but counts all", () => {
    const keys = Array.from({ length: 250 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
    planResult = () => ok(planJson({}, keys));
    const r = planRun(root, ID, opts());
    expect(r.ok && [r.plan.toRun, r.plan.shown.length, r.plan.counts.fresh]).toEqual([250, 200, 250]);
  });
  it("the answer holds no vendor id and no id-like field", () => {
    const r = planRun(root, ID, opts());
    const text = JSON.stringify(r);
    expect(text).not.toContain(V1);
    expect(text).not.toMatch(/golfapi|vendor|longId/i);
    expect(Object.keys((r as { plan: object }).plan).sort()).toEqual(["beyondLimit", "counts", "done", "inScope", "rows", "run", "sha", "shown", "skipped", "startedAt", "toRun", "token"]);
  });
  it("older driver code: the fixed sentence, status 500", () => {
    planResult = () => ({ code: 2, stdout: "", stderr: `usage: x [-h]\nbatch_us.py: error: unrecognized arguments: --plan\n`, timedOut: false, overflow: false });
    expect(planRun(root, ID, opts())).toEqual({ ok: false, status: 500, error: NO_PREVIEW, detail: null });
  });
  it("another failure gives the redacted tail of stderr, never the whole of it", () => {
    planResult = () => ({
      code: 1, stdout: "", timedOut: false, overflow: false,
      stderr: `noise\n[batch_us] cannot read ${String(launch.script)} for ${V1}\nTraceback secret-ish\n`,
    });
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: false, status: 500, error: "The list preview failed." });
    const detail = (r as { detail: string }).detail;
    expect(detail).toContain("[batch_us] cannot read");
    for (const bad of [V1, String(launch.script), "noise", "Traceback", base]) expect(JSON.stringify(r)).not.toContain(bad);
  });
  it("a failure with nothing useful on stderr has no detail", () => {
    planResult = () => ({ code: 1, stdout: "", stderr: "chatter\n", timedOut: false, overflow: false });
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, detail: null });
  });
  it("timeout, too much output and unreadable output are fixed sentences", () => {
    planResult = () => ({ code: null, stdout: "", stderr: "", timedOut: true, overflow: false });
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, error: "The list preview took longer than 30 seconds." });
    planResult = () => ({ code: null, stdout: "", stderr: "", timedOut: false, overflow: true });
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, error: "The list preview printed too much output." });
    planResult = () => ok("not json\n");
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, error: "The list preview gave an answer the console cannot read.", detail: null });
    planResult = () => ok(planJson() + planJson());
    expect(planRun(root, ID, opts())).toMatchObject({
      ok: false, status: 500, error: "The list preview gave an answer the console cannot read.",
      detail: "The preview printed more than a preview should. Check the board: if a run started, it shows there.",
    });
  });
  it("a plan whose hash is not the file's hash is refused", () => {
    planResult = () => ok(planJson({ worklistSha256: "b".repeat(64) }));
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 500, error: "The preview does not match the work list file. Open the preview again." });
  });
});

describe("startRun", () => {
  const WRONG = "The work list changed after the preview. Open the preview again.";
  it("a wrong hash is refused before any spawn or log file", async () => {
    expect(await startRun(root, ID, "c".repeat(64), at(), startTok("c".repeat(64), at()), opts())).toEqual({ ok: false, status: 409, error: WRONG, detail: null });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("the right hash spawns exactly what Resume would spawn", async () => {
    const r = await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts());
    expect(r).toMatchObject({ ok: true, phase: "running" });
    expect(spawns).toHaveLength(1);
    const l = parseRunFile(runFileJson({ launch }))?.launch;
    const checked = { python: path.join(base, "bin", "python"), script: fs.realpathSync(String(launch.script)), cwd: fs.realpathSync(String(launch.cwd)) };
    const spec = buildResumeSpec(l as never, checked);
    expect(spawns[0]).toMatchObject({ command: spec.command, args: spec.args });
    expect(spawns[0].options).toMatchObject({ cwd: spec.cwd, detached: true });
    expect(fs.readdirSync(controlDir()).filter((n) => n.startsWith("driver."))).toHaveLength(1);
  });
  it("a changed list: Resume refuses, Start with the new hash runs", async () => {
    fs.writeFileSync(wl, "key,golfapi_id\nadded,row\n");
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: expect.stringContaining("work list changed since") });
    expect(spawns).toHaveLength(0);
    expect(await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts())).toMatchObject({ ok: true });
    expect(spawns).toHaveLength(1);
  });
  it("shares the other refusals with Resume", async () => {
    alive.add(4242);
    expect(await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts())).toMatchObject({ ok: false, status: 409 });
    expect(spawns).toHaveLength(0);
  });
  it("sends the secrets the recorded start needs, like Resume", async () => {
    setup({}, { secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] });
    await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts());
    expect(spawns[0].options.env).toMatchObject({ PLAYBOOK_ID_SECRET: SECRET, GOLFAPI_KEY: GKEY });
  });
});

describe("security bindings", () => {
  it("the plan carries the recorded start time", () => {
    const r = planRun(root, ID, opts());
    expect(r.ok && r.plan.startedAt).toBe(at());
  });
  it("a run file replaced after the preview (same list) is refused, nothing spawned", async () => {
    const seen = at();
    writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:45:00.000000+00:00" });
    expect(await startRun(root, ID, shaOf(wl), seen, startTok(shaOf(wl), seen), opts())).toEqual({
      ok: false, status: 409, error: "This run was started again after the preview. Open the preview again.", detail: null,
    });
    expect(spawns).toHaveLength(0);
    expect(fs.existsSync(controlDir())).toBe(false);
  });
  it("the hash is never taken from the size and write time cache", async () => {
    const old = shaOf(wl);
    loadBoard(root, ID, opts()); // primes the hash cache
    const st = fs.statSync(wl);
    fs.writeFileSync(wl, "key,golfapi_id\n".replace("key", "kex"));
    fs.utimesSync(wl, st.atime, st.mtime);
    expect(fs.statSync(wl).size).toBe(st.size);
    expect(await startRun(root, ID, old, at(), startTok(old, at()), opts())).toMatchObject({ ok: false, error: "The work list changed after the preview. Open the preview again." });
    expect(spawns).toHaveLength(0);
  });
  it("the plan child gets no AWS value, no secret, no bytecode writing", () => {
    setup({}, { secretEnv: ["GOLFAPI_KEY"], env: { CD_UPLOAD: "none", AWS_PROFILE: "p" } });
    planRun(root, ID, opts({ env: { GOLFAPI_KEY: GKEY, AWS_PROFILE: "p", AWS_SECRET_ACCESS_KEY: "zzz", MY_TOKEN: "t", PATH: "/usr/bin" } }));
    const env = plans[0].options.env;
    expect(Object.keys(env).filter((n) => n.startsWith("AWS_"))).toEqual([]);
    expect(env).toMatchObject({ PYTHONDONTWRITEBYTECODE: "1", CD_UPLOAD: "none", PATH: "/usr/bin" });
    expect(JSON.stringify(env)).not.toMatch(/zzz|GOLFKEY|MY_TOKEN/);
  });
  it("a second preview of the same run while one is being read is refused", () => {
    let inner: unknown;
    planResult = () => { inner = planRun(root, ID, opts()); return ok(planJson()); };
    expect(planRun(root, ID, opts())).toMatchObject({ ok: true });
    expect(inner).toEqual({ ok: false, status: 409, error: "A preview for this run is already being read.", detail: null });
    expect(planRun(root, ID, opts())).toMatchObject({ ok: true });
  });
});

describe("board startBlocked", () => {
  const control = () => {
    const r = loadBoard(root, ID, opts());
    if (!r.ok) throw new Error("no board");
    return r.board.control;
  };
  it("null for a stopped run, even when the list changed (resumeBlocked then names it)", () => {
    expect(control().startBlocked).toBeNull();
    fs.writeFileSync(wl, "changed\n");
    resetPipelineCaches();
    expect(control()).toMatchObject({ startBlocked: null, resumeBlocked: expect.stringContaining("work list changed") });
  });
  it("a sentence while running, while an earlier process lives, and while the lock is held", () => {
    alive.add(4242);
    expect(control().startBlocked).toBe("This run is already running.");
    alive.delete(4242);
    makeRun(root, ID, { markers: { [K1]: marker(K1, { pid: 777 }) } });
    groups.add(777);
    expect(control().startBlocked).toContain("earlier start");
    groups.clear();
    fs.writeFileSync(path.join(root, ID, "state", "lock.json"), JSON.stringify({ pid: 999, host: "test-host" }));
    alive.add(999);
    expect(control().startBlocked).toContain("lock");
  });
  it("a sentence when the start command cannot be run", () => {
    setup({ control: { version: 0 } });
    expect(control().startBlocked).toContain("older driver code");
  });
});
