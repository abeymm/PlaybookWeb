import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as route from "../pipeline/worklist/route";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";

const { POST } = route;
const U = "http://localhost:3000/local/api/pipeline/worklist";
const H = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const post = (body: unknown, headers: Record<string, string> = H, length?: number): Request => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(U, { method: "POST", headers: { ...headers, "content-length": String(length ?? Buffer.byteLength(text)) }, body: text });
};
const MARK = "MARKER-VENDOR-ID-777";

afterEach(() => vi.unstubAllEnvs());

describe("the worklist route", () => {
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", toRun: [K1] }) });
    makeRun(root, "grp/live", { run: runFileJson({ host: os.hostname(), pid: process.pid, control: { version: 1 }, toRun: [K1] }) });
  });
  const search = (extra: Record<string, unknown> = {}) => ({ run: "grp/old", action: "search", query: "links", ...extra });
  const add = (extra: Record<string, unknown> = {}) => ({ run: "grp/old", action: "add", keys: [K1], ...extra });

  it("exports POST only", () => {
    expect(Object.keys(route).filter((k) => ["GET", "PUT", "PATCH", "DELETE", "HEAD"].includes(k))).toEqual([]);
  });
  it("is behind the write gate and the runs root", async () => {
    expect((await POST(post(search(), { ...H, origin: "http://evil.example" }))).status).toBe(403);
    expect((await POST(post(search(), { ...H, "content-type": "text/plain" }))).status).toBe(415);
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", "");
    expect((await POST(post(search()))).status).toBe(503);
    vi.stubEnv("NODE_ENV", "production");
    expect((await POST(post(search()))).status).toBe(404);
  });
  it("400 for a bad body, unknown fields and wrong types", async () => {
    const bodies: unknown[] = [
      "not json", "[]", "null", { run: "grp/old" }, { action: "search", query: "ab" }, { run: "../x", action: "search", query: "ab" }, { run: "grp/old", action: "kill" },
      search({ query: 5 }), search({ query: undefined }), search({ state: 5 }), search({ extra: 1 }), search({ keys: [K1] }),
      add({ keys: "x" }), add({ keys: [5] }), add({ keys: undefined }), add({ query: "ab" }), add({ state: "NV" }), add({ extra: 1 }),
    ];
    for (const b of bodies) expect((await POST(post(b))).status, JSON.stringify(b)).toBe(400);
  });
  it("400 for input the rules refuse (nothing is run)", async () => {
    for (const b of [search({ query: "a" }), search({ query: "--db-dir x" }), search({ state: "nv" }), search({ query: "x".repeat(81) }), add({ keys: [] }), add({ keys: [K1, K1] }), add({ keys: ["bad"] })]) {
      const res = await POST(post(b));
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ detail: null, error: expect.any(String) });
    }
  });
  it("content-length is required and capped at 1 KB, also when it lies", async () => {
    const noLength = new Request(U, { method: "POST", headers: H, body: JSON.stringify(search()) });
    expect((await POST(noLength)).status).toBe(400);
    expect((await POST(post("x".repeat(2000)))).status).toBe(413);
    expect((await POST(post(JSON.stringify(search({ pad: "x".repeat(5000) })), H, 40))).status).toBe(400);
  });
  it("404 for a run the server does not list", async () => {
    expect((await POST(post({ ...search(), run: "grp/none" }))).status).toBe(404);
    expect((await POST(post({ ...add(), run: "grp/none" }))).status).toBe(404);
  });
  it("409 with the blocker sentence when the recorded start is refused; no path or id in any answer", async () => {
    for (const b of [search(), add(), { ...search(), run: "grp/live" }]) {
      const res = await POST(post(b));
      expect(res.status).toBe(409);
      const text = JSON.stringify(await res.json());
      expect(text).toContain("older driver code");
      for (const bad of [root, MARK, "FAKE-VENDOR", path.sep + "Users"]) expect(text).not.toContain(bad);
    }
    expect(fs.existsSync(path.join(root, "grp/old/state/control"))).toBe(false);
  });
});
