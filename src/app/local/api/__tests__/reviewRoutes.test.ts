import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { GET as queueGET } from "../review/queue/route";
import { GET as courseGET } from "../review/course/[key]/route";
import { GET as layerGET } from "../review/course/[key]/layer/[name]/route";
import { PUT as overridesPUT } from "../review/course/[key]/overrides/route";
import { copyFixture, K1 } from "@/lib/localflow/review/__tests__/helpers";
import { makeRun, runFileJson, tempRoot } from "@/lib/localflow/pipeline/__tests__/helpers";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";

const URL0 = "http://localhost:3000/local/api/review/x";
const get = (host = "localhost:3000") => new Request(URL0, { headers: { host } });
const put = (body: unknown, host = "localhost:3000") =>
  new Request(URL0, { method: "PUT", headers: { host, "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) });
const keyCtx = (key: string) => ({ params: Promise.resolve({ key }) });
const layerCtx = (key: string, name: string) => ({ params: Promise.resolve({ key, name }) });

afterEach(() => vi.unstubAllEnvs());

describe("every review handler is gated", () => {
  it("404 outside next dev", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await queueGET(get())).status).toBe(404);
    expect((await courseGET(get(), keyCtx(K1))).status).toBe(404);
    expect((await layerGET(get(), layerCtx(K1, "aerial"))).status).toBe(404);
    expect((await overridesPUT(put({}), keyCtx(K1))).status).toBe(404);
  });
  it("403 for a foreign host or cross-site origin", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await queueGET(get("evil.example"))).status).toBe(403);
    expect((await courseGET(get("192.168.1.5:3000"), keyCtx(K1))).status).toBe(403);
    expect((await layerGET(get("evil.example"), layerCtx(K1, "aerial"))).status).toBe(403);
    expect((await overridesPUT(put({}, "evil.example"), keyCtx(K1))).status).toBe(403);
    const cross = new Request(URL0, { method: "PUT", headers: { host: "localhost:3000", origin: "https://evil.example" }, body: "{}" });
    expect((await overridesPUT(cross, keyCtx(K1))).status).toBe(403);
  });
});

describe("with a root", () => {
  let root: string;
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    root = copyFixture();
    vi.stubEnv("LOCAL_REVIEW_RUN_ROOT", root);
  });

  it("503 when the root is not set", async () => {
    vi.stubEnv("LOCAL_REVIEW_RUN_ROOT", "");
    expect((await queueGET(get())).status).toBe(503);
  });
  it("queue + course + layer", async () => {
    const q = await (await queueGET(get())).json();
    expect(q.rows).toHaveLength(2);
    const c = await courseGET(get(), keyCtx(K1));
    expect(c.status).toBe(200);
    expect((await c.json()).review.courseKey).toBe(K1);
    const l = await layerGET(get(), layerCtx(K1, "aerial"));
    expect(l.status).toBe(200);
    expect(l.headers.get("content-type")).toBe("image/jpeg");
    expect((await layerGET(get(), layerCtx(K1, "review.json"))).status).toBe(404);
    expect((await courseGET(get(), keyCtx("../x"))).status).toBe(400);
  });
  it("PUT validates (400), refuses a self-crossing redraw (400), caps the body (413), writes only the override file (200)", async () => {
    expect((await overridesPUT(put("not json"), keyCtx(K1))).status).toBe(400);
    expect((await overridesPUT(put({ rev: 0, decision: { itemId: "zzz" } }), keyCtx(K1))).status).toBe(400);
    const dec = { itemId: "h07-green", hole: 7, action: "redraw", candidateId: null, note: "", at: "2026-11-20T10:00:00.000Z" };
    const bow = { ...dec, geometry: { type: "Polygon", coordinates: [[[0, 0], [2, 2], [2, 0], [0, 2], [0, 0]]] } };
    expect((await overridesPUT(put({ rev: 0, decision: bow }), keyCtx(K1))).status).toBe(400);
    expect((await overridesPUT(put({ rev: 0, decision: { ...dec, action: "accept", geometry: null, note: "x".repeat(300_000) } }), keyCtx(K1))).status).toBe(413);
    expect(fs.existsSync(path.join(root, "overrides"))).toBe(false);
    const good = { rev: 0, decision: { itemId: "h03-flag-TEE_OFF_HOLE", hole: 3, action: "accept", candidateId: null, geometry: null, note: "", at: "2026-11-20T10:00:00.000Z" } };
    const res = await overridesPUT(put(good), keyCtx(K1));
    expect(res.status).toBe(200);
    expect((await res.json()).overrides.rev).toBe(1);
    expect(fs.existsSync(path.join(root, "overrides", `${K1}.json`))).toBe(true);
    expect((await overridesPUT(put(good), keyCtx(K1))).status).toBe(409);
  });
});

describe("with ?run=<run id>", () => {
  const RUN = "grp/r1";
  const withRun = (id: string, method = "GET", body?: unknown) => {
    const url = `${URL0}?run=${encodeURIComponent(id)}`;
    return method === "PUT"
      ? new Request(url, { method, headers: { host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) })
      : new Request(url, { headers: { host: "localhost:3000" } });
  };
  const files = (dir: string): string[] => fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]).sort() : [];
  const good = (note: string) => ({ rev: 0, decision: { itemId: "h03-flag-TEE_OFF_HOLE", hole: 3, action: "accept", candidateId: null, geometry: null, note, at: "2026-11-20T10:00:00.000Z" } });
  let runs: string;
  let runFolder: string;
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "development");
    resetPipelineCaches();
    runs = tempRoot();
    runFolder = makeRun(runs, RUN, { run: runFileJson() });
    fs.cpSync(copyFixture(), runFolder, { recursive: true });
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", runs);
    vi.stubEnv("LOCAL_REVIEW_RUN_ROOT", "");
  });

  it("queue, course and layer GET read the run, with the review root unset", async () => {
    expect((await (await queueGET(withRun(RUN))).json()).rows).toHaveLength(2);
    const c = await courseGET(withRun(RUN), keyCtx(K1));
    expect(c.status).toBe(200);
    expect((await c.json()).review.courseKey).toBe(K1);
    expect((await layerGET(withRun(RUN), layerCtx(K1, "aerial"))).status).toBe(200);
  });
  it("a bad id is 400 on all four handlers", async () => {
    for (const id of ["", "../x", "a/b/c"]) {
      expect((await queueGET(withRun(id))).status).toBe(400);
      expect((await courseGET(withRun(id), keyCtx(K1))).status).toBe(400);
      expect((await layerGET(withRun(id), layerCtx(K1, "aerial"))).status).toBe(400);
      expect((await overridesPUT(withRun(id, "PUT", good("x")), keyCtx(K1))).status).toBe(400);
    }
  });
  it("an unlisted id is 404 on all four handlers", async () => {
    expect((await queueGET(withRun("nope"))).status).toBe(404);
    expect((await courseGET(withRun("nope"), keyCtx(K1))).status).toBe(404);
    expect((await layerGET(withRun("nope"), layerCtx(K1, "aerial"))).status).toBe(404);
    expect((await overridesPUT(withRun("nope", "PUT", good("x")), keyCtx(K1))).status).toBe(404);
  });
  it("503 when the runs root is unset, even with a valid review root (old code answered 200)", async () => {
    vi.stubEnv("LOCAL_REVIEW_RUN_ROOT", copyFixture());
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", "");
    expect((await queueGET(withRun(RUN))).status).toBe(503);
    expect((await queueGET(withRun("../x"))).status).toBe(503);
  });
  it("a run folder swapped for a symlink inside the 5 s list cache is 404, and nothing is written through the link", async () => {
    expect((await queueGET(withRun(RUN))).status).toBe(200); // fills the list cache
    const target = makeRun(tempRoot(), "t", { run: runFileJson() });
    fs.cpSync(copyFixture(), target, { recursive: true });
    fs.renameSync(runFolder, path.join(tempRoot(), "moved"));
    fs.symlinkSync(target, runFolder);
    const before = files(target);
    expect((await queueGET(withRun(RUN))).status).toBe(404);
    expect((await overridesPUT(withRun(RUN, "PUT", good("x")), keyCtx(K1))).status).toBe(404);
    expect(files(target)).toEqual(before);
    expect(fs.existsSync(path.join(target, "overrides"))).toBe(false);
  });

  it("PUT and GET with ?run=R touch only R; PUT without run touches only the env folder E", async () => {
    const env = copyFixture();
    vi.stubEnv("LOCAL_REVIEW_RUN_ROOT", env);
    const envBefore = files(env);

    const res = await overridesPUT(withRun(RUN, "PUT", good("in run")), keyCtx(K1));
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(runFolder, "overrides", `${K1}.json`))).toBe(true);
    expect(files(env)).toEqual(envBefore);
    expect(fs.existsSync(path.join(env, "overrides"))).toBe(false);

    const fromRun = await (await courseGET(withRun(RUN), keyCtx(K1))).json();
    expect(fromRun.overrides.rev).toBe(1);
    expect(JSON.stringify(fromRun.overrides)).toContain("in run");
    const fromEnv = await (await courseGET(get(), keyCtx(K1))).json();
    expect(fromEnv.overrides?.rev ?? 0).toBe(0);

    const runFileBefore = fs.readFileSync(path.join(runFolder, "overrides", `${K1}.json`), "utf8");
    const runFilesBefore = files(runFolder);
    expect((await overridesPUT(put(good("in env")), keyCtx(K1))).status).toBe(200);
    expect(fs.existsSync(path.join(env, "overrides", `${K1}.json`))).toBe(true);
    expect(fs.readFileSync(path.join(runFolder, "overrides", `${K1}.json`), "utf8")).toBe(runFileBefore);
    expect(files(runFolder)).toEqual(runFilesBefore);
  });
});
