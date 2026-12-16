import { describe, it, expect, beforeEach } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PlanRequest, PlanResult, SpawnHandle, SpawnRequest } from "../controlFacts";
import { DRIVE_NOT_ATTACHED, NO_DRIVE_ROOT, UPLOAD_OR_DRIVE, UPLOAD_CHANGED } from "../control";
import { planRun, resumeRun, startRun } from "../controlServer";
import { createNewRun, driveReason, driveReady, planNewRun, templateUpload } from "../newRunServer";
import { resetPipelineCaches, type ServerOpts } from "../server";
import { startToken } from "../control";
import { K1, K2, makeRun, ledgerRow, runFileJson, tempRoot, V1 } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const TEMPLATE = "grp/a";
const MARK = "/Volumes/MARKDRIVE-77/deep";
const PUSH_MARK = "s3://MARKBUCKET-9f3a/MARKPREFIX-77b";
let base: string;
let root: string;
let wl: string;
let spawns: SpawnRequest[];
let plans: PlanRequest[];
let env: Record<string, string>;
let attached: boolean;

const argAfter = (a: string[], flag: string): string => a[a.indexOf(flag) + 1];
const shaOf = (file: string): string => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const ok = (stdout: string): PlanResult => ({ code: 0, stdout, stderr: "", timedOut: false, overflow: false });
const GOOD = JSON.stringify({ created: true, reused: false, rows: 0 }) + "\n";

function opts(over: Partial<ServerOpts> = {}): ServerOpts {
  return {
    hostname: "test-host", isAlive: () => false, killGroup: () => { throw Object.assign(new Error("gone"), { code: "ESRCH" }); }, now: () => NOW, sleep: async () => undefined, env,
    playbookRoot: fs.realpathSync(base), trainingRoots: [path.join(fs.realpathSync(base), "Train")], allowedPython: path.join(base, "bin", "python"),
    secretAvailable: () => true, loadSecret: () => "SEKRET", driveDirExists: (p) => attached && p === MARK,
    runTool: async (req) => {
      const list = argAfter(req.args, "--worklist");
      fs.mkdirSync(path.dirname(list), { recursive: true });
      fs.writeFileSync(list, "golfapi_id,key,class,shard,state,region\n");
      return { code: 0, stdout: GOOD, stderr: "", timedOut: false, overflow: false };
    },
    spawnDetached: (req): SpawnHandle => {
      spawns.push(req);
      const out = argAfter(req.args, "--out-root");
      fs.mkdirSync(path.join(out, "state"), { recursive: true });
      fs.writeFileSync(path.join(out, "state", "run.json"), JSON.stringify(runFileJson({ host: "test-host", pid: 4300, startedAt: "2026-12-11T00:00:00.000000+00:00", toRun: [] })));
      return { onExit: () => undefined, unref: () => undefined };
    },
    runPlan: (req) => { plans.push(req); return ok(JSON.stringify({ plan: 1, worklistSha256: shaOf(wl), rows: 1, inScope: 1, done: 0, skipped: 0, beyondLimit: 0, toRun: [{ key: K1, club: "A", course: "B", city: "C", state: "NV" }], upload: { doneNotUploaded: 0, where: "drive" } }) + "\n"); },
    ...over,
  };
}

function setup(extra: string[]): void {
  base = fs.realpathSync(tempRoot());
  root = path.join(base, "runs");
  const scriptDir = path.join(base, "Train", "segformer_green", "golfapi_pipeline", "golfapi");
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(base, "bin"), { recursive: true });
  fs.mkdirSync(path.join(base, "db"));
  fs.writeFileSync(path.join(scriptDir, "batch_us.py"), "# x");
  fs.writeFileSync(path.join(scriptDir, "worklist_tool.py"), "# tool");
  fs.writeFileSync(path.join(base, "bin", "python"), "");
  wl = path.join(base, "worklist-file.csv");
  fs.writeFileSync(wl, "key,golfapi_id\n");
  const launch = {
    python: path.join(base, "bin", "python"), script: path.join(scriptDir, "batch_us.py"), cwd: path.join(base, "Train"),
    argv: ["--out-root", path.join(root, TEMPLATE), "--worklist", wl, "--db-dir", path.join(base, "db"), "--workers", "2", "--stages", "seed,generate", ...extra, "--", "--read-stats"],
    env: { CD_UPLOAD: "none" }, secretEnv: [],
  };
  makeRun(root, TEMPLATE, {
    run: runFileJson({ host: "test-host", pid: 4242, startedAt: "2026-12-10T23:10:00.000000+00:00", toRun: [K1, K2], control: { version: 1 }, launch, worklist: { path: wl, sha256: shaOf(wl) }, stageOrder: ["seed", "generate"], defaultStages: ["seed", "generate"] }),
    ledger: [ledgerRow(K1, { golfapiId: V1 })],
  });
}

beforeEach(() => {
  resetPipelineCaches();
  spawns = [];
  plans = [];
  attached = true;
  env = { PATH: "/usr/bin", PLAYBOOK_DRIVE_ROOT: MARK, PLAYBOOK_PUSH_ROOT: PUSH_MARK };
  setup([]);
});

const input = (over: Record<string, unknown> = {}) => ({ template: TEMPLATE, name: "new1", folder: "grp", workers: 4, upload: false, removeLocal: false, ...over }) as Parameters<typeof planNewRun>[1];
const gone = (v: unknown): boolean => ![MARK, "MARKDRIVE", "PLAYBOOK_DRIVE_ROOT"].some((bad) => JSON.stringify(v).includes(bad));

describe("driveReady and driveReason", () => {
  it("only booleans and a small reason leave; the folder is never returned", () => {
    expect(driveReady(opts())).toBe(true);
    expect(driveReason(opts())).toBeNull();
    attached = false;
    expect(driveReady(opts())).toBe(false);
    expect(driveReason(opts())).toBe("missing");
    expect(driveReady(opts({ env: { PATH: "/usr/bin" } }))).toBe(false);
    expect(driveReason(opts({ env: { PATH: "/usr/bin" } }))).toBe("unset");
    expect(driveReady(opts({ env: { PLAYBOOK_DRIVE_ROOT: "relative/dir" } }))).toBe(false);
    expect(driveReason(opts({ env: { PLAYBOOK_DRIVE_ROOT: "relative/dir" } }))).toBe("invalid");
  });
});

describe("new run with the drive", () => {
  it("plans a move to the drive: the answer says so and carries no folder", () => {
    const p = planNewRun(root, input({ drive: true }), opts());
    if (!p.ok) throw new Error(p.error);
    expect(p.plan.upload).toEqual({ on: true, removeLocal: true, drive: true });
    expect(gone(p.plan)).toBe(true);
    const other = planNewRun(root, input(), opts());
    if (!other.ok) throw new Error(other.error);
    expect(other.plan.token).not.toBe(p.plan.token);
  });
  it("drive with upload or with removeLocal is a 400 with the plain sentence", () => {
    for (const over of [{ drive: true, upload: true }, { drive: true, removeLocal: true }, { drive: true, upload: true, removeLocal: true }]) {
      expect(planNewRun(root, input(over), opts())).toMatchObject({ ok: false, status: 400, error: UPLOAD_OR_DRIVE });
    }
  });
  it("drive when it is not ready is a 409 like the upload without its root", () => {
    expect(planNewRun(root, input({ drive: true }), opts({ env: { PATH: "/usr/bin" } }))).toMatchObject({ ok: false, status: 409, error: NO_DRIVE_ROOT });
    attached = false;
    expect(planNewRun(root, input({ drive: true }), opts())).toMatchObject({ ok: false, status: 409, error: DRIVE_NOT_ATTACHED });
  });
  it("a template with a bare --drive-root can be copied without the drive, even with no drive set", () => {
    setup(["--drive-root", "--delete-local-after-push"]);
    attached = false;
    expect(templateUpload(root, TEMPLATE)).toEqual({ on: true, removeLocal: true, drive: true });
    const p = planNewRun(root, input(), opts({ env: { PATH: "/usr/bin" } }));
    expect(p).toMatchObject({ ok: true });
  });
  it("create starts the driver with the bare flag and the folder in the child's environment only", async () => {
    const p = planNewRun(root, input({ drive: true }), opts());
    if (!p.ok) throw new Error(p.error);
    const created = await createNewRun(root, { ...input({ drive: true }), token: p.plan.token }, opts());
    expect(created).toMatchObject({ ok: true });
    expect(spawns).toHaveLength(1);
    const args = spawns[0].args;
    expect(args).toContain("--drive-root");
    expect(args).toContain("--delete-local-after-push");
    expect(args).not.toContain("--push-root");
    expect(args.some((a) => a.includes(MARK))).toBe(false);
    expect(spawns[0].options.env.PLAYBOOK_DRIVE_ROOT).toBe(MARK);
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(gone(created)).toBe(true);
  });
  it("create without the drive never gives the child the drive folder", async () => {
    const p = planNewRun(root, input(), opts());
    if (!p.ok) throw new Error(p.error);
    await createNewRun(root, { ...input(), token: p.plan.token }, opts());
    expect(spawns[0].options.env.PLAYBOOK_DRIVE_ROOT).toBeUndefined();
    expect(spawns[0].args).not.toContain("--drive-root");
  });
  it("a token from a check without the drive cannot create a drive run", async () => {
    const p = planNewRun(root, input(), opts());
    if (!p.ok) throw new Error(p.error);
    expect(await createNewRun(root, { ...input({ drive: true }), token: p.plan.token }, opts())).toMatchObject({ ok: false, status: 409 });
    expect(spawns).toHaveLength(0);
  });
});

describe("start, resume and plan of a drive run", () => {
  beforeEach(() => setup(["--drive-root", "--delete-local-after-push"]));
  const startedAt = (): string => String((JSON.parse(fs.readFileSync(path.join(root, TEMPLATE, "state", "run.json"), "utf8")) as Record<string, unknown>).startedAt);
  it("resume gives the driver the drive folder (and not the upload root)", async () => {
    const r = await resumeRun(root, TEMPLATE, opts(), { on: true, removeLocal: true, drive: true });
    expect(r.ok).toBe(true);
    expect(spawns[0].options.env.PLAYBOOK_DRIVE_ROOT).toBe(MARK);
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(spawns[0].args.some((a) => a.includes(MARK))).toBe(false);
  });
  it("resume is refused when the drive is unset or not attached, and nothing is spawned", async () => {
    expect(await resumeRun(root, TEMPLATE, opts({ env: { PATH: "/usr/bin" } }), { on: true, removeLocal: true, drive: true })).toMatchObject({ ok: false, status: 409, error: NO_DRIVE_ROOT });
    attached = false;
    resetPipelineCaches();
    expect(await resumeRun(root, TEMPLATE, opts(), { on: true, removeLocal: true, drive: true })).toMatchObject({ ok: false, status: 409, error: DRIVE_NOT_ATTACHED });
    expect(spawns).toHaveLength(0);
  });
  it("resume with the page's old upload choice is refused", async () => {
    expect(await resumeRun(root, TEMPLATE, opts(), { on: true, removeLocal: true })).toMatchObject({ ok: false, error: UPLOAD_CHANGED });
  });
  it("the plan child gets the folder, and the answer says drive without it", async () => {
    const r = planRun(root, TEMPLATE, opts());
    if (!r.ok) throw new Error(r.error);
    expect(plans[0].options.env.PLAYBOOK_DRIVE_ROOT).toBe(MARK);
    expect(r.plan.upload).toMatchObject({ on: true, removeLocal: true, drive: true });
    expect(r.plan.token).toBe(startToken(shaOf(wl), startedAt(), { on: true, removeLocal: true, drive: true }));
    expect(gone(r.plan)).toBe(true);
  });
  it("start with the plan's token works, and driver text never shows the folder", async () => {
    const r = planRun(root, TEMPLATE, opts());
    if (!r.ok) throw new Error(r.error);
    const s = await startRun(root, TEMPLATE, shaOf(wl), startedAt(), r.plan.token as string, opts());
    expect(s.ok).toBe(true);
    expect(spawns[0].options.env.PLAYBOOK_DRIVE_ROOT).toBe(MARK);
  });
});
