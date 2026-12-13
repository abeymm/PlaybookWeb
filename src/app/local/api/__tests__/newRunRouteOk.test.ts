import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { POST } from "../pipeline/newrun/route";
import { GET as runsGET } from "../pipeline/runs/route";
import type { PlanRequest, PlanResult, SpawnHandle, SpawnRequest } from "@/lib/localflow/pipeline/controlFacts";
import { resetPipelineCaches, type ServerOpts } from "@/lib/localflow/pipeline/server";
import { K1, makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";

// The route takes no options, so the server functions get the fake tool and spawn through this wrapper; the route itself runs unchanged.
const injected = vi.hoisted(() => ({ opts: undefined as unknown }));
vi.mock("@/lib/localflow/pipeline/newRunServer", async (orig) => {
  const m = await orig<typeof import("@/lib/localflow/pipeline/newRunServer")>();
  const o = (): ServerOpts | undefined => injected.opts as ServerOpts | undefined;
  return {
    ...m,
    planNewRun: (r: string, i: Parameters<typeof m.planNewRun>[1]) => m.planNewRun(r, i, o()),
    createNewRun: (r: string, i: Parameters<typeof m.createNewRun>[1]) => m.createNewRun(r, i, o()),
    templateUsable: (r: string, id: string) => m.templateUsable(r, id, o()),
    uploadReady: () => m.uploadReady(o()),
  };
});

const U = "http://localhost:3000/local/api/pipeline/newrun";
const H = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const post = (body: unknown): Request => {
  const text = JSON.stringify(body);
  return new Request(U, { method: "POST", headers: { ...H, "content-length": String(Buffer.byteLength(text)) }, body: text });
};
const NOW = Date.parse("2026-12-10T23:30:00+00:00");
let base: string;
let root: string;
let alive: Set<number>;
let toolCalls: PlanRequest[];
let spawns: SpawnRequest[];

afterEach(() => vi.unstubAllEnvs());

beforeEach(() => {
  resetPipelineCaches();
  alive = new Set();
  toolCalls = [];
  spawns = [];
  vi.stubEnv("NODE_ENV", "development");
  base = fs.realpathSync(tempRoot());
  root = path.join(base, "runs");
  vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
  const scriptDir = path.join(base, "Train", "segformer_green", "golfapi_pipeline", "golfapi");
  fs.mkdirSync(scriptDir, { recursive: true });
  fs.mkdirSync(path.join(base, "bin"));
  fs.mkdirSync(path.join(base, "db"));
  fs.writeFileSync(path.join(scriptDir, "batch_us.py"), "# x");
  fs.writeFileSync(path.join(scriptDir, "worklist_tool.py"), "# tool");
  fs.writeFileSync(path.join(base, "bin", "python"), "");
  fs.writeFileSync(path.join(base, "wl.csv"), "key,golfapi_id\n");
  const launch = {
    python: path.join(base, "bin", "python"), script: path.join(scriptDir, "batch_us.py"), cwd: path.join(base, "Train"),
    argv: ["--out-root", path.join(root, "grp/a"), "--worklist", path.join(base, "wl.csv"), "--db-dir", path.join(base, "db"), "--stages", "seed", "--", "--read-stats"],
    env: { CD_UPLOAD: "none" }, secretEnv: [],
  };
  makeRun(root, "grp/a", { run: runFileJson({ host: "test-host", pid: 4242, toRun: [K1], control: { version: 1 }, launch }) });
  injected.opts = {
    hostname: "test-host", isAlive: (p: number) => alive.has(p), now: () => NOW, sleep: async () => undefined, env: { PATH: "/usr/bin" },
    playbookRoot: base, trainingRoots: [path.join(base, "Train")], allowedPython: path.join(base, "bin", "python"), secretAvailable: () => true, loadSecret: () => "SEKRET",
    runTool: async (req: PlanRequest): Promise<PlanResult> => {
      toolCalls.push(req);
      const list = req.args[req.args.indexOf("--worklist") + 1];
      fs.mkdirSync(path.dirname(list), { recursive: true });
      fs.writeFileSync(list, "golfapi_id,key,class,shard,state,region\n");
      return { code: 0, stdout: JSON.stringify({ created: true, reused: false, rows: 0 }) + "\n", stderr: "", timedOut: false, overflow: false };
    },
    spawnDetached: (req: SpawnRequest): SpawnHandle => {
      spawns.push(req);
      const out = req.args[req.args.indexOf("--out-root") + 1];
      fs.mkdirSync(path.join(out, "state"), { recursive: true });
      fs.writeFileSync(path.join(out, "state", "run.json"), JSON.stringify(runFileJson({ host: "test-host", pid: 4300, startedAt: "2026-12-11T00:00:00.000000+00:00", toRun: [] })));
      alive.add(4300);
      return { onExit: () => undefined, unref: () => undefined };
    },
  } satisfies ServerOpts;
});

const body = { template: "grp/a", name: "n1", folder: "grp", workers: 3 };
const clean = (text: string): boolean => ![base, "--out-root", "--worklist", "--db-dir", "python", "batch_us", "SEKRET", "worklist-"].some((bad) => text.includes(bad));

describe("the newrun route, success", () => {
  it("plan answers 200 with the checked values only", async () => {
    const res = await POST(post({ action: "plan", ...body }));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({ ok: true, run: "grp/n1", steps: ["seed"], workers: 3, retry: false, token: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(clean(text)).toBe(true);
    expect(toolCalls).toHaveLength(0);
  });
  it("create answers 200 {ok, run} and starts the driver", async () => {
    const plan = await (await POST(post({ action: "plan", ...body }))).json();
    const res = await POST(post({ action: "create", ...body, token: plan.token }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, run: "grp/n1" });
    expect(toolCalls).toHaveLength(1);
    expect(spawns).toHaveLength(1);
    expect(fs.existsSync(path.join(root, "grp", "n1", "state", "run.json"))).toBe(true);
  });
  it("create with a stale token answers 409 with the stale-check sentence and no path", async () => {
    const plan = await (await POST(post({ action: "plan", ...body }))).json();
    const res = await POST(post({ action: "create", ...body, workers: 4, token: plan.token }));
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: "Something changed since the check. Check again.", detail: null });
    expect(spawns).toHaveLength(0);
  });
  it("the runs answer marks the template and carries no path, argv or environment value", async () => {
    const res = await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }));
    const text = await res.text();
    expect(JSON.parse(text).runs.find((r: { id: string }) => r.id === "grp/a")).toMatchObject({ canCopy: true, workers: 2 });
    expect(clean(text)).toBe(true);
    expect(text).not.toContain("CD_UPLOAD");
  });
});

describe("the newrun route with upload", () => {
  const MARK = "s3://MARKBUCKET-9f3a/MARKPREFIX-77b";
  const setEnv = (env: Record<string, string>): void => {
    (injected.opts as { env: Record<string, string> }).env = env;
  };
  const noMark = (text: string): void => {
    for (const m of ["MARKBUCKET", "MARKPREFIX", "s3:"]) expect(text).not.toContain(m);
  };
  it("plan answers the form's choice; the push root marker never appears in any answer", async () => {
    setEnv({ PATH: "/usr/bin", PLAYBOOK_PUSH_ROOT: MARK });
    const res = await POST(post({ action: "plan", ...body, upload: true, removeLocal: true }));
    const text = await res.text();
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toMatchObject({ ok: true, upload: { on: true, removeLocal: true } });
    noMark(text);
    const runs = await (await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }))).text();
    expect(JSON.parse(runs).uploadReady).toBe(true);
    noMark(runs);
  });
  it("a plan made without upload cannot create a run with it (409 stale), no spawn", async () => {
    setEnv({ PATH: "/usr/bin", PLAYBOOK_PUSH_ROOT: MARK });
    const plan = await (await POST(post({ action: "plan", ...body }))).json();
    const res = await POST(post({ action: "create", ...body, upload: true, token: plan.token }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Something changed since the check. Check again.", detail: null });
    expect(spawns).toHaveLength(0);
  });
  it("create with upload starts the driver with the bare flag and answers without the root", async () => {
    setEnv({ PATH: "/usr/bin", PLAYBOOK_PUSH_ROOT: MARK });
    const plan = await (await POST(post({ action: "plan", ...body, upload: true }))).json();
    const res = await POST(post({ action: "create", ...body, upload: true, token: plan.token }));
    const text = await res.text();
    expect(res.status).toBe(200);
    noMark(text);
    expect(spawns[0].args).toContain("--push-root");
    expect(spawns[0].args).not.toContain(MARK);
    expect(spawns[0].options.env.PLAYBOOK_PUSH_ROOT).toBe(MARK);
  });
  it("upload chosen on a console without the root: 409 with the fixed sentence", async () => {
    setEnv({ PATH: "/usr/bin" });
    const res = await POST(post({ action: "plan", ...body, upload: true }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain("upload is not set up on this console");
    const runs = JSON.parse(await (await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }))).text());
    expect(runs.uploadReady).toBe(false);
  });
});
