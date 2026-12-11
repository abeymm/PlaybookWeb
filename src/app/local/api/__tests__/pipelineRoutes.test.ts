import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { GET as runsGET } from "../pipeline/runs/route";
import { GET as boardGET } from "../pipeline/board/route";
import { GET as logGET } from "../pipeline/log/route";
import { GET as holeGET } from "../pipeline/hole/route";
import { GET as mergedGET } from "../pipeline/merged/route";
import { GET as finalGET } from "../pipeline/final/route";
import { GET as courseGET } from "../pipeline/course/route";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, K2, K3, makeRun, tempRoot, runFileJson, ledgerRow, marker, V1 } from "@/lib/localflow/pipeline/__tests__/helpers";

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
    expect((await holeGET(get(q({ run: "a", key: K1, n: "1" })))).status).toBe(404);
    expect((await courseGET(get(q({ run: "a", key: K1 })))).status).toBe(404);
    expect((await mergedGET(get(q({ run: "a", key: K1 })))).status).toBe(404);
    expect((await finalGET(get(q({ run: "a", key: K1 })))).status).toBe(404);
  });
  it("403 for a foreign host", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await runsGET(get("", "evil.example"))).status).toBe(403);
    expect((await boardGET(get(q({ run: "a" }), "192.168.1.5:3000"))).status).toBe(403);
    expect((await logGET(get(q({ run: "a", key: K1 }), "evil.example"))).status).toBe(403);
    expect((await holeGET(get(q({ run: "a", key: K1, n: "1" }), "evil.example"))).status).toBe(403);
    expect((await courseGET(get(q({ run: "a", key: K1 }), "evil.example"))).status).toBe(403);
    expect((await mergedGET(get(q({ run: "a", key: K1 }), "evil.example"))).status).toBe(403);
    expect((await finalGET(get(q({ run: "a", key: K1 }), "evil.example"))).status).toBe(403);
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
    expect((await holeGET(get(q({ run: "grp/a", key: K1, n: "1" })))).status).toBe(503);
    expect((await mergedGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(503);
    expect((await finalGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(503);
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
    const mods = [await import("../pipeline/runs/route"), await import("../pipeline/board/route"), await import("../pipeline/log/route"), await import("../pipeline/hole/route"), await import("../pipeline/course/route")];
    for (const mod of mods) {
      const m = mod as Record<string, unknown>;
      expect(typeof m.GET).toBe("function");
      for (const verb of ["POST", "PUT", "PATCH", "DELETE"]) expect(m[verb]).toBeUndefined();
    }
  });
  it("hole: happy path, picked fields, no-store, no vendor id", async () => {
    makeRun(root, "grp/a", { files: { [`runs/${K1}/holes/05.json`]: JSON.stringify({ classes: { green: [[[[1, 2], [1, 3], [2, 3]]]] }, imagery: [{ kind: "naip" }], golfapiId: V1 }) } });
    const res = await holeGET(get(q({ run: "grp/a", key: K1, n: "5" })));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ key: K1, hole: 5, classCounts: { green: 1 } });
    expect(body.polygons[0].rings[0][0]).toEqual([2, 1]);
    expect(JSON.stringify(body)).not.toMatch(/imagery|FAKE-/);
  });
  it("hole: 404 hole not ready for a missing or truncated file (not 500)", async () => {
    makeRun(root, "grp/a", { files: { [`runs/${K1}/holes/03.json`]: '{"classes": {"gr' } });
    for (const n of ["3", "4"]) {
      const res = await holeGET(get(q({ run: "grp/a", key: K1, n })));
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "hole not ready" });
    }
  });
  it("merged: happy path, picked fields, no-store, no vendor id", async () => {
    const ring = [[37.0, -122.0], [37.0, -121.99], [37.01, -121.99]];
    makeRun(root, "grp/a", { files: { [`runs/${K1}/course_nosam.json`]: JSON.stringify({ merged: { green: [[ring]] }, counts: { green: { raw: 2, merged: 1 } }, imagery: [{ kind: "naip" }], golfapiId: V1 }) } });
    const res = await mergedGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ key: K1, stale: false, counts: { green: { raw: 2, merged: 1 } } });
    expect(body.polygons).toHaveLength(1);
    expect(JSON.stringify(body)).not.toMatch(/imagery|golfapiId|FAKE-/);
  });
  it("merged: 404 not ready for a missing or truncated file (not 500)", async () => {
    const res = await mergedGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "merged shapes not ready" });
    makeRun(root, "grp/a", { files: { [`runs/${K1}/course_nosam.json`]: '{"merged": {"gr' } });
    expect((await mergedGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(404);
  });
  it("merged: 400 for a bad key or run shape; 404 for an unlisted run", async () => {
    expect((await mergedGET(get(q({ run: "grp/a", key: "../x" })))).status).toBe(400);
    expect((await mergedGET(get(q({ run: "grp/a" })))).status).toBe(400);
    for (const run of ["../x", "/etc", "a/b/c", "", "grp/../x"]) expect((await mergedGET(get(q({ run, key: K1 })))).status, run).toBe(400);
    expect((await mergedGET(get(q({ key: K1 })))).status).toBe(400);
    expect((await mergedGET(get(q({ run: "nope", key: K1 })))).status).toBe(404);
  });
  it("final: happy path, picked fields, no-store", async () => {
    const pts = [{ lat: 37.0, lng: -122.0 }, { lat: 37.0, lng: -121.99 }, { lat: 37.01, lng: -121.99 }];
    const file = [{ features: [{ osmId: "f1", tags: { golf: "green" }, coordinates: pts }], holes: [{ holeNumber: 1, featureIds: [] }], generator: { relevance: { limitM: 50, dropped: { tree: 1 }, treesCut: 0, lines: 0 } } }];
    makeRun(root, "grp/a", { files: { [`runs/${K1}/cache/${K1}.json`]: JSON.stringify(file) } });
    const res = await finalGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ key: K1, counts: { green: 1 }, unowned: 1, cleanup: { limitM: 50, dropped: { tree: 1 }, treesCut: 0, lines: 0 } });
    expect(body.polygons).toHaveLength(1);
  });
  it("final: never returns an id field or an unknown field", async () => {
    const M = "LEAK-MARKER";
    const pts = [{ lat: 37.0, lng: -122.0 }, { lat: 37.0, lng: -121.99 }, { lat: 37.01, lng: -121.99 }];
    const file = [{
      osmId: M, id: M, apiCourseId: M, extraCourse: M,
      features: [{ osmId: M, id: M, teeId: M, golfapiId: M, extra: M, tags: { golf: "green", name: M }, coordinates: pts, centroid: { lat: 37, lng: -122 } }],
      holes: [{ holeNumber: 1, id: M, osmId: M, courseId: M, centerlineId: M, featureIds: [], extraHole: M }],
      generator: { source: M, relevance: { limitM: 50, dropped: { tree: 1, [M]: 2 }, treesCut: 0, lines: 0, extra: M } },
    }];
    makeRun(root, "grp/a", { files: { [`runs/${K1}/cache/${K1}.json`]: JSON.stringify(file) } });
    const res = await finalGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(200);
    expect(JSON.stringify(await res.json())).not.toContain(M);
    const course = await courseGET(get(q({ run: "grp/a", key: K1 })));
    expect(JSON.stringify(await course.json())).not.toContain(M);
  });
  it("final: 404 not ready for a missing or truncated file (not 500)", async () => {
    const res = await finalGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "final course not ready" });
    makeRun(root, "grp/a", { files: { [`runs/${K1}/cache/${K1}.json`]: '[{"features": [{"os' } });
    expect((await finalGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(404);
  });
  it("final: 400 for a bad key or run shape; 404 for an unlisted run", async () => {
    expect((await finalGET(get(q({ run: "grp/a", key: "../x" })))).status).toBe(400);
    expect((await finalGET(get(q({ run: "grp/a" })))).status).toBe(400);
    for (const run of ["../x", "/etc", "a/b/c", "", "grp/../x"]) expect((await finalGET(get(q({ run, key: K1 })))).status, run).toBe(400);
    expect((await finalGET(get(q({ key: K1 })))).status).toBe(400);
    expect((await finalGET(get(q({ run: "nope", key: K1 })))).status).toBe(404);
  });
  it("hole: 400 for a bad key, run shape or n; 404 for an unlisted run", async () => {
    expect((await holeGET(get(q({ run: "grp/a", key: "../x", n: "1" })))).status).toBe(400);
    expect((await holeGET(get(q({ run: "grp/a", n: "1" })))).status).toBe(400);
    for (const run of ["../x", "/etc", "a/b/c", "", "grp/../x"]) expect((await holeGET(get(q({ run, key: K1, n: "1" })))).status, run).toBe(400);
    expect((await holeGET(get(q({ key: K1, n: "1" })))).status).toBe(400);
    for (const n of ["0", "100", "1.5", "abc", "", "-1", "../1", "1e1", " 5", "05x"]) expect((await holeGET(get(q({ run: "grp/a", key: K1, n })))).status, `n=${n}`).toBe(400);
    expect((await holeGET(get(q({ run: "grp/a", key: K1 })))).status).toBe(400);
    expect((await holeGET(get(q({ run: "nope", key: K1, n: "1" })))).status).toBe(404);
  });
  it("course: happy path, no-store, no vendor id", async () => {
    makeRun(root, "grp/a", { files: { [`runs/${K1}/qc.json`]: JSON.stringify({ verdict: "ACCEPT", findings: [{ code: "A", tier: "INFO", hole: 2, evidence: `id ${V1}` }] }) } });
    const res = await courseGET(get(q({ run: "grp/a", key: K1 })));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(body).toMatchObject({ key: K1, lane: "current", qc: { verdict: "ACCEPT" } });
    expect(JSON.stringify(body)).not.toContain("FAKE-");
  });
  it("course: 400 for a bad key or run shape, 404 for an unlisted run or unknown course", async () => {
    expect((await courseGET(get(q({ run: "grp/a", key: "../x" })))).status).toBe(400);
    expect((await courseGET(get(q({ run: "grp/a" })))).status).toBe(400);
    for (const run of ["../x", "/etc", "a/b/c", "", "grp/../x"]) expect((await courseGET(get(q({ run, key: K1 })))).status, run).toBe(400);
    expect((await courseGET(get(q({ key: K1 })))).status).toBe(400);
    expect((await courseGET(get(q({ run: "nope", key: K1 })))).status).toBe(404);
    const res = await courseGET(get(q({ run: "grp/a", key: K3 })));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "course not found" });
  });
  it("an odd key in run.json still gives a 200 board", async () => {
    makeRun(root, "odd", { run: runFileJson({ toRun: [K1, "../x"] }) });
    resetPipelineCaches();
    expect((await boardGET(get(q({ run: "odd" })))).status).toBe(200);
  });
});
