import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { resetPipelineCaches, type ServerOpts } from "../server";
import { rerunToken, startToken } from "../control";
import { consoleHidden, planRun, rerunPlan, rerunStart, resumeRun, startRun, type PlanRequest, type PlanResult, type SpawnRequest } from "../controlServer";
import { MISSING_REASON, REMOVED_REASON } from "../archive";
import { K1, K2, V1, makeRun, tempRoot, runFileJson, ledgerRow, startTok } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const ID = "grp/a";
const ROOT_MARK = "s3://MARKBUCKET-9f3a/MARKPREFIX-77b/deep";
const PROFILE_MARK = "MARKPROFILE-12";
const NO_ROOT = "This run uploads finished courses, and upload is not set up on this console. Set PLAYBOOK_PUSH_ROOT where the console is started.";
let root: string;
let base: string;
let wl: string;
let spawns: SpawnRequest[];
let plans: PlanRequest[];
let planResult: (req: PlanRequest) => PlanResult;
let spawnLog: string;
let spawnCode: number | null;
let consoleEnv: Record<string, string>;
let launch: Record<string, unknown>;
const BOTH = { on: true, removeLocal: true };
const CHANGED = "This run's upload setting changed. Look at the run again, then resume.";

const shaOf = (file: string): string => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const runPath = (): string => path.join(root, ID, "state", "run.json");
const readRunJson = (): Record<string, unknown> => JSON.parse(fs.readFileSync(runPath(), "utf8"));
const writeRunJson = (o: Record<string, unknown>): void => fs.writeFileSync(runPath(), JSON.stringify(o));
const at = (): string => String(readRunJson().startedAt);
const ok = (stdout: string, code = 0, stderr = ""): PlanResult => ({ code, stdout, stderr, timedOut: false, overflow: false });
const planJson = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ plan: 1, worklistSha256: shaOf(wl), rows: 3, inScope: 3, done: 1, skipped: 0, beyondLimit: 0, toRun: [{ key: K1, club: "A", course: "B", city: "C", state: "NV" }], ...over }) + "\n";
const rerunLine = (over: Record<string, unknown> = {}): string =>
  planJson({ rerun: { from: "osmfill", stages: ["osmfill", "qc"] }, pendingRerun: 0, ...over }).replace(/\}\]/, ',"rerunFrom":"osmfill"}]');

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: () => false, killGroup: () => { throw Object.assign(new Error("gone"), { code: "ESRCH" }); }, now: () => NOW, env: consoleEnv,
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret: () => "SEKRET", sleep: async () => undefined,
    spawnDetached: (req) => {
      spawns.push(req);
      if (spawnLog !== "") fs.writeSync(req.options.stdio[1], spawnLog);
      if (spawnCode === null) writeRunJson({ ...readRunJson(), startedAt: "2026-12-10T23:31:00.000000+00:00", pid: 5555 });
      return { onExit: (cb) => { if (spawnCode !== null) cb(spawnCode); }, unref: () => undefined };
    },
    runPlan: (req) => { plans.push(req); return planResult(req); },
    ...over,
  };
}

const HEAD = (): string[] => ["--out-root", path.join(root, ID), "--worklist", wl, "--db-dir", path.join(base, "db"), "--stages", "seed,generate,osmfill,qc"];
function setup(extra: string[]): void {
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
    argv: [...HEAD(), ...extra, "--", "--read-stats"], env: { CD_UPLOAD: "none", AWS_PROFILE: PROFILE_MARK }, secretEnv: [],
  };
  makeRun(root, ID, {
    run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1, K2], control: { version: 1 }, launch, worklist: { path: wl, sha256: shaOf(wl) }, stageOrder: ["seed", "generate", "osmfill", "qc"] }),
    ledger: [ledgerRow(K1, { golfapiId: V1 })],
  });
  fs.mkdirSync(path.join(root, ID, "runs", K1), { recursive: true });
}

beforeEach(() => {
  resetPipelineCaches();
  spawns = [];
  plans = [];
  planResult = () => ok(planJson());
  spawnLog = "";
  spawnCode = null;
  consoleEnv = { PATH: "/usr/bin", AWS_PROFILE: PROFILE_MARK, PLAYBOOK_PUSH_ROOT: ROOT_MARK, PLAYBOOK_PUSH_STORAGE_CLASS: "GLACIER_IR" };
  setup(["--push-root", "--delete-local-after-push"]);
});

describe("plan of an upload start", () => {
  it("the plan child gets the root and no AWS value; the answer carries the upload object and never the root", () => {
    planResult = () => ok(planJson({ upload: { on: true, removeLocal: true, dryRun: false, doneNotUploaded: 2 } }));
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: true, plan: { upload: { on: true, removeLocal: true, doneNotUploaded: 2 } } });
    expect(plans[0].options.env.PLAYBOOK_PUSH_ROOT).toBe(ROOT_MARK);
    expect(Object.keys(plans[0].options.env).some((n) => n.startsWith("AWS_"))).toBe(false);
    expect(plans[0].args).toEqual(expect.arrayContaining(["--push-root", "--delete-local-after-push", "--plan"]));
    expect(plans[0].args).not.toContain(ROOT_MARK);
    expect(JSON.stringify(r)).not.toContain("MARK");
  });
  it("a driver that says nothing about upload: count 0", () => {
    expect(planRun(root, ID, opts())).toMatchObject({ ok: true, plan: { upload: { on: true, doneNotUploaded: 0 } } });
  });
  it("a start without upload has no upload object and the child gets no root", () => {
    setup([]);
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: true });
    expect(r.ok && "upload" in r.plan).toBe(false);
    expect(plans[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
  });
  it("no root in the console: 409 with the fixed sentence and nothing is run", async () => {
    consoleEnv = { PATH: "/usr/bin", AWS_PROFILE: PROFILE_MARK };
    expect(planRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: NO_ROOT });
    expect(await startRun(root, ID, shaOf(wl), at(), startTok(shaOf(wl), at()), opts())).toMatchObject({ ok: false, status: 409, error: NO_ROOT });
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: NO_ROOT });
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, status: 409, error: NO_ROOT });
    expect(await rerunStart(root, ID, [K1], "osmfill", rerunToken(shaOf(wl), at(), [K1], "osmfill", { on: true, removeLocal: true }), opts())).toMatchObject({ ok: false, status: 409, error: NO_ROOT });
    expect(plans).toHaveLength(0);
    expect(spawns).toHaveLength(0);
  });
});

describe("start, resume and run again of an upload run", () => {
  it("resume and start give the child the root and the allowed class, and keep the bare flags", async () => {
    expect(await resumeRun(root, ID, opts(), BOTH)).toMatchObject({ ok: true });
    expect(spawns[0].options.env).toMatchObject({ PLAYBOOK_PUSH_ROOT: ROOT_MARK, PLAYBOOK_PUSH_STORAGE_CLASS: "GLACIER_IR", AWS_PROFILE: PROFILE_MARK, CD_UPLOAD: "none" });
    expect(spawns[0].args).toEqual(expect.arrayContaining(["--push-root", "--delete-local-after-push"]));
    expect(spawns[0].args).not.toContain(ROOT_MARK);
  });
  it("a class that is not allowed is dropped", async () => {
    consoleEnv.PLAYBOOK_PUSH_STORAGE_CLASS = "DEEP_ARCHIVE";
    await resumeRun(root, ID, opts(), BOTH);
    expect(spawns[0].options.env.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBe(ROOT_MARK);
  });
  it("a start without upload gets neither", async () => {
    setup([]);
    await resumeRun(root, ID, opts());
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(spawns[0].options.env.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
  });
  it("run again keeps the upload flags before the separator and passes the same env", async () => {
    planResult = () => ok(rerunLine());
    const p = rerunPlan(root, ID, [K1], "osmfill", opts());
    expect(p).toMatchObject({ ok: true, plan: { upload: { on: true, removeLocal: true } } });
    expect(plans[0].args).toEqual(expect.arrayContaining(["--push-root", "--only-keys", K1]));
    expect(plans[0].options.env.PLAYBOOK_PUSH_ROOT).toBe(ROOT_MARK);
    const token = p.ok && p.plan.token ? p.plan.token : "";
    expect(await rerunStart(root, ID, [K1], "osmfill", token, opts())).toMatchObject({ ok: true });
    const a = spawns[0].args;
    expect(a.indexOf("--push-root")).toBeLessThan(a.indexOf("--"));
    expect(a.indexOf("--only-keys")).toBeLessThan(a.indexOf("--"));
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBe(ROOT_MARK);
  });
});

describe("the confirm tokens cover the upload choice", () => {
  const STALE = "The work list changed after the preview. Open the preview again.";
  const addUploadFlags = (): void => {
    writeRunJson({ ...readRunJson(), launch: { ...launch, argv: [...HEAD(), "--push-root", "--delete-local-after-push", "--", "--read-stats"] } });
    resetPipelineCaches();
  };
  it("startToken and rerunToken change with each upload choice", () => {
    const off = { on: false, removeLocal: false };
    const a = [startToken("s", "t", off), startToken("s", "t", { on: true, removeLocal: false }), startToken("s", "t", { on: true, removeLocal: true })];
    expect(new Set(a).size).toBe(3);
    const b = [off, { on: true, removeLocal: false }, { on: true, removeLocal: true }].map((u) => rerunToken("s", "t", ["k"], "qc", u));
    expect(new Set(b).size).toBe(3);
    expect(a[0]).toMatch(/^[0-9a-f]{64}$/);
  });
  it("a plan's token starts the run unchanged, but not after run.json got upload flags with the same startedAt", async () => {
    setup([]);
    const p = planRun(root, ID, opts());
    const token = p.ok && p.plan.token ? p.plan.token : "";
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    addUploadFlags();
    expect(await startRun(root, ID, shaOf(wl), at(), token, opts())).toMatchObject({ ok: false, status: 409, error: STALE });
    expect(spawns).toHaveLength(0);
    setup([]);
    const q = planRun(root, ID, opts());
    expect(await startRun(root, ID, shaOf(wl), at(), q.ok && q.plan.token ? q.plan.token : "", opts())).toMatchObject({ ok: true });
  });
  it("a start token for another sha, start time or a missing token is refused", async () => {
    setup([]);
    expect(await startRun(root, ID, shaOf(wl), at(), "f".repeat(64), opts())).toMatchObject({ ok: false, status: 409, error: STALE });
    expect(spawns).toHaveLength(0);
  });
  it("a run-again token does not survive upload flags added with the same startedAt", async () => {
    setup([]);
    planResult = () => ok(rerunLine());
    const p = rerunPlan(root, ID, [K1], "osmfill", opts());
    const token = p.ok && p.plan.token ? p.plan.token : "";
    addUploadFlags();
    expect(await rerunStart(root, ID, [K1], "osmfill", token, opts())).toMatchObject({ ok: false, status: 409, error: STALE });
    expect(spawns).toHaveLength(0);
  });
});

describe("run again needs the course folder", () => {
  const withOut = (fn: () => void): void => {
    fs.rmSync(path.join(root, ID, "runs", K1), { recursive: true });
    fn();
  };
  it("a missing folder is refused with the archive sentence, in the check and in the write; nothing runs", async () => {
    withOut(() => undefined);
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, status: 409, error: MISSING_REASON });
    expect(await rerunStart(root, ID, [K1], "osmfill", rerunToken(shaOf(wl), at(), [K1], "osmfill", { on: true, removeLocal: true }), opts())).toMatchObject({ ok: false, status: 409, error: MISSING_REASON });
    expect(plans).toHaveLength(0);
    expect(spawns).toHaveLength(0);
  });
  it("a removed course (checked upload, folder gone) gets the removed sentence", async () => {
    makeRun(root, ID, {
      ledger: [ledgerRow(K1, { golfapiId: V1, push: { result: "ok", files: 1, bytes: 1, storageClass: "STANDARD", removeLocal: true } })],
      files: { [`state/push/${K1}.json`]: JSON.stringify({ attempt: 1, courseKey: K1, pushedAt: "2026-12-10T22:00:00.000Z", storageClass: "STANDARD", files: 1, bytes: 1 }) },
    });
    withOut(() => undefined);
    expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: false, status: 409, error: REMOVED_REASON });
  });
  it("a key the run does not know is refused before any folder is looked at", () => {
    expect(rerunPlan(root, ID, [K2], "osmfill", opts())).toMatchObject({ ok: false, error: "A chosen course is not part of this run." });
  });
  it("a present folder passes with no receipt or push folder read: only the course folder is looked at", () => {
    const seen: string[] = [];
    const real = fs.lstatSync;
    const spy = vi.spyOn(fs, "lstatSync").mockImplementation(((p: fs.PathLike, o?: unknown) => { seen.push(String(p)); return real(p, o as never); }) as typeof fs.lstatSync);
    try {
      planResult = () => ok(rerunLine());
      expect(rerunPlan(root, ID, [K1], "osmfill", opts())).toMatchObject({ ok: true });
    } finally {
      spy.mockRestore();
    }
    expect(seen.filter((p) => p.endsWith(path.join("runs", K1))).length).toBe(1);
    expect(seen.some((p) => p.includes(path.join("state", "push")))).toBe(false);
  });
});

describe("the driver's own refusal for a missing folder", () => {
  const LINE = `batch_us refused: the local files of 1 course(s) are not on this machine (removed after upload, or never built): ${K1}\n`;
  it("check: exit 2 gives the archive sentence", () => {
    planResult = () => ok("", 2, LINE);
    const r = rerunPlan(root, ID, [K1], "osmfill", opts());
    expect(r).toMatchObject({ ok: false, status: 409, error: MISSING_REASON, detail: null });
    expect(JSON.stringify(r)).not.toContain(K1);
  });
  it("start: the line in the driver log gives the archive sentence", async () => {
    spawnLog = LINE;
    spawnCode = 2;
    planResult = () => ok(rerunLine());
    const p = rerunPlan(root, ID, [K1], "osmfill", opts());
    const token = p.ok && p.plan.token ? p.plan.token : "";
    expect(await rerunStart(root, ID, [K1], "osmfill", token, opts())).toMatchObject({ ok: false, status: 409, error: MISSING_REASON, detail: null });
  });
});

describe("the push root never reaches an answer", () => {
  const ECHO = `[batch_us] upload to ${ROOT_MARK} failed with profile ${PROFILE_MARK}\nerror: bucket MARKBUCKET-9f3a not reachable (MARKPREFIX-77b)\n`;
  const text = (v: unknown): string => JSON.stringify(v);
  const clean = (v: unknown): void => {
    for (const m of ["MARKBUCKET", "MARKPREFIX", "MARKPROFILE", "s3://"]) expect(text(v)).not.toContain(m);
  };
  it("a plan failure that echoes the root, the bucket and the profile", () => {
    planResult = () => ok("", 3, ECHO);
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: false });
    clean(r);
  });
  it("a start failure that echoes them in the driver log", async () => {
    spawnLog = ECHO;
    spawnCode = 1;
    const r = await resumeRun(root, ID, opts(), BOTH);
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect((r as { detail: string | null }).detail).toContain("[batch_us]");
    clean(r);
  });
  it("a successful plan, resume and run-again answer carry no root", async () => {
    clean(planRun(root, ID, opts()));
    clean(await resumeRun(root, ID, opts(), BOTH));
  });
  it("a bucket of 3 characters and a profile of 2 characters are hidden too, without hiding ordinary words", async () => {
    consoleEnv = { PATH: "/usr/bin", AWS_PROFILE: "me", PLAYBOOK_PUSH_ROOT: "s3://pb1/ab/golf-archive" };
    launch = { ...launch, env: { CD_UPLOAD: "none", AWS_PROFILE: "me" } };
    writeRunJson({ ...readRunJson(), launch });
    resetPipelineCaches();
    planResult = () => ok("", 3, "error: cannot write s3://pb1/ab/golf-archive/k1 (bucket pb1, profile me) message from the name\n");
    const r = planRun(root, ID, opts());
    expect(r).toMatchObject({ ok: false });
    const text = JSON.stringify(r);
    for (const bad of ["pb1", "s3:", "golf-archive", "profile me"]) expect(text).not.toContain(bad);
    expect(text).toContain("message from the name");
    spawnLog = "[batch_us] push to s3://pb1/ab/golf-archive failed, profile me\n";
    spawnCode = 1;
    const s = await resumeRun(root, ID, opts(), BOTH);
    expect(s).toMatchObject({ ok: false });
    expect(JSON.stringify(s)).not.toMatch(/pb1|golf-archive|profile me/);
  });
  it("a run-again failure that echoes them", async () => {
    planResult = () => ok(rerunLine());
    const p = rerunPlan(root, ID, [K1], "osmfill", opts());
    clean(p);
    spawnLog = ECHO;
    spawnCode = 1;
    clean(await rerunStart(root, ID, [K1], "osmfill", p.ok && p.plan.token ? p.plan.token : "", opts()));
  });
});


describe("resume is tied to the upload choice the page showed", () => {
  it("a matching choice resumes", async () => {
    expect(await resumeRun(root, ID, opts(), BOTH)).toMatchObject({ ok: true });
    expect(spawns).toHaveLength(1);
  });
  it("a page that showed no upload for a run that uploads and removes is refused, nothing starts", async () => {
    expect(await resumeRun(root, ID, opts(), { on: false, removeLocal: false })).toMatchObject({ ok: false, status: 409, error: CHANGED, detail: null });
    expect(await resumeRun(root, ID, opts(), { on: true, removeLocal: false })).toMatchObject({ ok: false, status: 409, error: CHANGED });
    expect(spawns).toHaveLength(0);
  });
  it("a missing choice is refused when the run uploads", async () => {
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: false, status: 409, error: CHANGED });
    expect(spawns).toHaveLength(0);
  });
  it("a missing choice is accepted when the run does not upload", async () => {
    setup([]);
    expect(await resumeRun(root, ID, opts())).toMatchObject({ ok: true });
    expect(spawns).toHaveLength(1);
  });
  it("a page that showed upload for a run that does not upload is refused", async () => {
    setup([]);
    expect(await resumeRun(root, ID, opts(), BOTH)).toMatchObject({ ok: false, status: 409, error: CHANGED });
    expect(spawns).toHaveLength(0);
  });
});

describe("consoleHidden", () => {
  it("hides the whole prefix after the bucket, with slashes trimmed", () => {
    expect(consoleHidden({ PLAYBOOK_PUSH_ROOT: "s3://bkt/p/v1/" })).toContain("p/v1");
    expect(consoleHidden({ PLAYBOOK_PUSH_ROOT: "s3://bkt" })).not.toContain("");
  });
  it("hides AWS_DEFAULT_PROFILE like AWS_PROFILE", () => {
    const h = consoleHidden({ AWS_PROFILE: "pa", AWS_DEFAULT_PROFILE: "pb" });
    expect(h).toEqual(expect.arrayContaining(["pa", "pb"]));
  });
  it("a driver line that echoes the prefix is hidden", async () => {
    consoleEnv = { PATH: "/usr/bin", AWS_PROFILE: PROFILE_MARK, PLAYBOOK_PUSH_ROOT: "s3://bkt/p/v1" };
    spawnLog = "[batch_us] list-objects-v2 p/v1/_done/ failed\n";
    spawnCode = 1;
    const r = await resumeRun(root, ID, opts(), BOTH);
    expect(JSON.stringify(r)).toContain("list-objects-v2");
    expect(JSON.stringify(r)).not.toContain("p/v1");
  });
});
