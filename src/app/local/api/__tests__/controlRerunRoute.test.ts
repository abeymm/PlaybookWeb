import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import * as route from "../pipeline/control/route";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";

const { POST } = route;
const U = "http://localhost:3000/local/api/pipeline/control";
const H = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const post = (body: unknown, headers: Record<string, string> = H, length?: number): Request => {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return new Request(U, { method: "POST", headers: { ...headers, "content-length": String(length ?? Buffer.byteLength(text)) }, body: text });
};

afterEach(() => vi.unstubAllEnvs());

const AT = "2026-12-10T23:10:00.000000+00:00";
const SHA = "a".repeat(64);
const ten = Array.from({ length: 10 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
const plan = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ run: "grp/old", action: "rerunPlan", keys: [K1], from: "qc", ...over });
const rerun = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ run: "grp/old", action: "rerun", keys: [K1], from: "qc", token: SHA, ...over });

describe("the control route: run again", () => {
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    const root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", toRun: [K1] }) });
  });

  it("is behind the write gate", async () => {
    expect((await POST(post(plan(), { ...H, origin: "http://evil.example" }))).status).toBe(403);
    expect((await POST(post(rerun(), { ...H, "content-type": "text/plain" }))).status).toBe(415);
  });
  it("a well formed request reaches the console and is refused with 409 when the run cannot start (nothing spawned)", async () => {
    expect((await POST(post(plan()))).status).toBe(409);
    expect((await POST(post(rerun()))).status).toBe(409);
  });
  it("404 for a run that is not listed", async () => {
    expect((await POST(post(plan({ run: "grp/none" })))).status).toBe(404);
  });
  it.each([
    ["an extra field", plan({ extra: 1 })], ["an extra field on rerun", rerun({ extra: 1 })], ["token on rerunPlan", plan({ token: SHA })],
    ["startedAt on rerunPlan", plan({ startedAt: AT })], ["sha on rerun", rerun({ sha: SHA })], ["startedAt on rerun", rerun({ startedAt: AT })], ["no keys field", plan({ keys: undefined })], ["no from field", plan({ from: undefined })],
    ["empty keys", plan({ keys: [] })], ["11 keys", plan({ keys: [...ten, K1] })], ["keys not a list", plan({ keys: K1 })], ["a non-string key", plan({ keys: [5] })],
    ["a bad key shape", plan({ keys: ["../x"] })], ["a 200 character key", plan({ keys: ["a".repeat(200)] })],
    ["from not text", plan({ from: 5 })], ["from with capitals", plan({ from: "QC" })], ["from with a comma", plan({ from: "qc,generate" })], ["from too long", plan({ from: "a".repeat(30) })],
    ["rerun without token", rerun({ token: undefined })], ["rerun with a bad token", rerun({ token: "abc" })], ["rerun with a capital token", rerun({ token: "A".repeat(64) })],
  ])("400 for %s", async (_n, body) => {
    expect((await POST(post(body))).status).toBe(400);
  });
  it("the 1 KB cap still holds 10 keys with a full rerun body (so the cap is not raised)", async () => {
    const body = rerun({ keys: ten, from: "reviewpack" });
    expect(Buffer.byteLength(JSON.stringify({ ...body, run: `${"g".repeat(100)}/${"r".repeat(100)}` }))).toBeLessThan(1024); // even with a 200 character run id
    expect((await POST(post(body))).status).toBe(409); // read and parsed, then refused by the run (no launch)
    expect((await POST(post(rerun({ pad: "x".repeat(1200) })))).status).toBe(413);
  });
});
