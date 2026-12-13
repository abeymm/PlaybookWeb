import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as route from "../pipeline/newrun/route";
import { GET as runsGET } from "../pipeline/runs/route";
import { NO_TEMPLATE } from "@/lib/localflow/pipeline/newRun";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";

const { POST } = route;
const U = "http://localhost:3000/local/api/pipeline/newrun";
const H = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const post = (body: unknown, headers: Record<string, string> = H, length?: number): Request => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(U, { method: "POST", headers: { ...headers, "content-length": String(length ?? Buffer.byteLength(text)) }, body: text });
};
const TOKEN = "a".repeat(64);
const plan = (extra: Record<string, unknown> = {}) => ({ action: "plan", template: "grp/old", name: "n1", folder: "grp", workers: 2, ...extra });
const create = (extra: Record<string, unknown> = {}) => ({ action: "create", template: "grp/old", name: "n1", folder: "grp", workers: 2, token: TOKEN, ...extra });

afterEach(() => vi.unstubAllEnvs());

describe("the newrun route", () => {
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", workers: 3, toRun: [K1] }) });
  });

  it("exports POST only", () => {
    expect(Object.keys(route).filter((k) => ["GET", "PUT", "PATCH", "DELETE", "HEAD"].includes(k))).toEqual([]);
  });
  it("is behind the write gate and the runs root", async () => {
    expect((await POST(post(plan(), { ...H, host: "evil.example", origin: "http://evil.example" }))).status).toBe(403);
    expect((await POST(post(plan(), { ...H, origin: "http://evil.example" }))).status).toBe(403);
    const noOrigin = Object.fromEntries(Object.entries(H).filter(([k]) => k !== "origin"));
    expect((await POST(post(plan(), noOrigin))).status).toBe(403);
    expect((await POST(post(plan(), { ...H, "content-type": "text/plain" }))).status).toBe(415);
    const get = await POST(new Request(U, { method: "GET", headers: H }));
    expect(get.status).toBe(405);
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", "");
    expect((await POST(post(plan()))).status).toBe(503);
    vi.stubEnv("NODE_ENV", "production");
    expect((await POST(post(plan()))).status).toBe(404);
  });
  it("400 for a bad body, unknown fields and wrong types", async () => {
    const bodies: unknown[] = [
      "not json", "[]", "null", {}, plan({ action: "kill" }), plan({ action: undefined }), plan({ template: "../x" }), plan({ template: 5 }), plan({ template: undefined }),
      plan({ name: 5 }), plan({ name: undefined }), plan({ folder: 5 }), plan({ folder: undefined }), plan({ workers: "2" }), plan({ workers: undefined }), plan({ workers: 1.5 }),
      plan({ upload: "yes" }), plan({ upload: 1 }), plan({ upload: null }), plan({ removeLocal: "no" }), plan({ removeLocal: 0 }), plan({ removeLocal: [] }),
      create({ upload: "true" }), create({ removeLocal: null }),
      plan({ extra: 1 }), plan({ token: TOKEN }), create({ token: undefined }), create({ token: "short" }), create({ token: "A".repeat(64) }), create({ token: 5 }), create({ extra: 1 }),
    ];
    for (const b of bodies) expect((await POST(post(b))).status, JSON.stringify(b)).toBe(400);
  });
  it("the two upload booleans are optional and strict: real booleans reach the server checks (409 here), nothing else does", async () => {
    for (const b of [plan({ upload: true }), plan({ upload: false, removeLocal: false }), plan({ upload: true, removeLocal: true }), create({ upload: true })]) {
      expect((await POST(post(b))).status, JSON.stringify(b)).toBe(409);
    }
  });
  it("removing local files without the upload is a 400 with the plain sentence", async () => {
    const res = await POST(post(plan({ removeLocal: true })));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "This start removes local files without an upload.", detail: null });
  });
  it("400 with a plain sentence for values the rules refuse (nothing is run)", async () => {
    for (const b of [plan({ name: "a/b" }), plan({ name: "State" }), plan({ folder: "private" }), plan({ workers: 0 }), plan({ workers: 99 }), create({ name: ".." })]) {
      const res = await POST(post(b));
      expect(res.status, JSON.stringify(b)).toBe(400);
      expect(await res.json()).toMatchObject({ detail: null, error: expect.any(String) });
    }
    expect(fs.existsSync(path.join(root, "grp", "n1"))).toBe(false);
  });
  it("content-length is required and capped at 1 KB, also when it lies", async () => {
    const noLength = new Request(U, { method: "POST", headers: H, body: JSON.stringify(plan()) });
    expect((await POST(noLength)).status).toBe(400);
    expect((await POST(post("x".repeat(2000)))).status).toBe(413);
    expect((await POST(post(JSON.stringify(plan({ pad: "x".repeat(5000) })), H, 40))).status).toBe(400);
  });
  it("404 for a template the server does not list", async () => {
    expect((await POST(post(plan({ template: "grp/none" })))).status).toBe(404);
    expect((await POST(post(create({ template: "grp/none" })))).status).toBe(404);
  });
  it("409 with the fixed sentence when the template has no usable start record; no path in the answer", async () => {
    for (const b of [plan(), create()]) {
      const res = await POST(post(b));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: NO_TEMPLATE, detail: null });
      expect(JSON.stringify(body)).not.toContain(root);
    }
    expect(fs.existsSync(path.join(root, "grp", "n1"))).toBe(false);
    expect(fs.existsSync(path.join(root, "grp", "private"))).toBe(false);
  });
});

describe("the runs answer", () => {
  it("carries canCopy and workers for each run (false without a usable start record)", async () => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    const root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", workers: 3, toRun: [K1] }) });
    makeRun(root, "grp/ledgeronly", { ledger: [] , ledgerText: "" });
    const res = await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }));
    const runs = (await res.json()).runs as { id: string; canCopy: boolean; workers: number | null }[];
    expect(runs.find((r) => r.id === "grp/old")).toMatchObject({ canCopy: false, workers: 3 });
    expect(runs.find((r) => r.id === "grp/ledgeronly")).toMatchObject({ canCopy: false, workers: null });
  });
  it("carries uploadReady as a boolean only and upload per run; the marker value of the push root never appears", async () => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    const root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", workers: 3, toRun: [K1] }) });
    const get = async () => (await (await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }))).text());
    vi.stubEnv("PLAYBOOK_PUSH_ROOT", "");
    const off = JSON.parse(await get());
    expect(off.uploadReady).toBe(false);
    expect(off.runs[0].upload).toEqual({ on: false, removeLocal: false });
    vi.stubEnv("PLAYBOOK_PUSH_ROOT", "s3://MARKBUCKET-9f3a/MARKPREFIX-77b");
    const text = await get();
    expect(JSON.parse(text).uploadReady).toBe(true);
    expect(text).not.toContain("MARK");
    expect(text).not.toContain("s3:");
  });
});
