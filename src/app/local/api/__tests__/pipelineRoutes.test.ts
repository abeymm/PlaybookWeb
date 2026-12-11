import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { GET as runsGET } from "../pipeline/runs/route";
import { GET as boardGET } from "../pipeline/board/route";
import { GET as logGET } from "../pipeline/log/route";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, K2, makeRun, tempRoot, runFileJson, ledgerRow, marker, V1 } from "@/lib/localflow/pipeline/__tests__/helpers";

const U = "http://localhost:3000/local/api/pipeline/x";
const get = (qs = "", host = "localhost:3000") => new Request(U + qs, { headers: { host } });
const q = (o: Record<string, string>) => "?" + new URLSearchParams(o).toString();

afterEach(() => vi.unstubAllEnvs());

describe("every pipeline handler is gated", () => {
  it("404 outside next dev", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect((await runsGET(get())).status).toBe(404);
    expect((await boardGET(get(q({ run: "a" })))).status).toBe(404);
    expect((await logGET(get(q({ run: "a", key: K1 })))).status).toBe(404);
  });
  it("403 for a foreign host", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await runsGET(get("", "evil.example"))).status).toBe(403);
    expect((await boardGET(get(q({ run: "a" }), "192.168.1.5:3000"))).status).toBe(403);
    expect((await logGET(get(q({ run: "a", key: K1 }), "evil.example"))).status).toBe(403);
  });
});

describe("with a root", () => {
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/a", {
      run: runFileJson({ host: "no-such-host", toRun: [K1, K2] }), ledger: [ledgerRow(K1, { status: "failed", attempt: 1 })],
      markers: { [K1]: marker(K1, { attempt: 2 }) }, logs: { [`${K1}.attempt2.log`]: `hello ${V1}` },
    });
  });

  it("503 when the setting is missing", async () => {
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", "");
    expect((await runsGET(get())).status).toBe(503);
    expect((await boardGET(get(q({ run: "grp/a" })))).status).toBe(503);
    expect((await logGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(503);
  });
  it("runs: lists the run, no vendor id, no-store", async () => {
    const res = await runsGET(get());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const text = JSON.stringify(await res.json());
    expect(text).toContain("grp/a");
    expect(text).not.toContain("FAKE-");
  });
  it("board: happy path, no vendor id", async () => {
    const res = await boardGET(get(q({ run: "grp/a" })));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body.run.id).toBe("grp/a");
    expect(body.current[0].key).toBe(K1);
    expect(body.pending[0].key).toBe(K2);
    expect(JSON.stringify(body)).not.toContain("FAKE-");
  });
  it("board: 400 for a missing or malformed id, 404 for an unlisted one", async () => {
    expect((await boardGET(get())).status).toBe(400);
    for (const run of ["../x", "/etc", "a/b/c", "..", "", "grp/../x"]) expect((await boardGET(get(q({ run })))).status, run).toBe(400);
    expect((await boardGET(get(q({ run: "nope" })))).status).toBe(404);
  });
  it("log: happy path hides the id", async () => {
    const res = await logGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ key: K1, attempt: 2, tail: "hello <id hidden>", note: null });
    expect(JSON.stringify(body)).not.toContain("FAKE-");
  });
  it("log: bad key 400, bad or unknown run 400/404", async () => {
    expect((await logGET(get(q({ run: "grp/a", key: "../x" })))).status).toBe(400);
    expect((await logGET(get(q({ run: "grp/a" })))).status).toBe(400);
    expect((await logGET(get(q({ run: "../x", key: K1 })))).status).toBe(400);
    expect((await logGET(get(q({ run: "nope", key: K1 })))).status).toBe(404);
  });
  it("every pipeline route exports only GET", async () => {
    const mods = [await import("../pipeline/runs/route"), await import("../pipeline/board/route"), await import("../pipeline/log/route")];
    for (const mod of mods) {
      const m = mod as Record<string, unknown>;
      expect(typeof m.GET).toBe("function");
      for (const verb of ["POST", "PUT", "PATCH", "DELETE"]) expect(m[verb]).toBeUndefined();
    }
  });
  it("an odd key in run.json still gives a 200 board", async () => {
    makeRun(root, "odd", { run: runFileJson({ toRun: [K1, "../x"] }) });
    resetPipelineCaches();
    expect((await boardGET(get(q({ run: "odd" })))).status).toBe(200);
  });
});
