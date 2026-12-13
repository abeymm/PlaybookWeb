import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

describe("the control route", () => {
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/live", { run: runFileJson({ host: os.hostname(), pid: process.pid, control: { version: 1 }, toRun: [K1] }) });
    makeRun(root, "grp/live2", { run: runFileJson({ host: os.hostname(), pid: process.pid, control: { version: 2 }, toRun: [K1] }) });
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", toRun: [K1] }) });
  });

  it("exports POST only", () => {
    expect(Object.keys(route).filter((k) => ["GET", "PUT", "PATCH", "DELETE", "HEAD"].includes(k))).toEqual([]);
  });
  it("is behind the write gate", async () => {
    expect((await POST(post({ run: "grp/old", action: "stop" }, { ...H, origin: "http://evil.example" }))).status).toBe(403);
    const noOrigin = Object.fromEntries(Object.entries(H).filter(([k]) => k !== "origin"));
    expect((await POST(post({ run: "grp/old", action: "stop" }, noOrigin))).status).toBe(403);
    expect((await POST(post({ run: "grp/old", action: "stop" }, { ...H, "content-type": "text/plain" }))).status).toBe(415);
    vi.stubEnv("NODE_ENV", "production");
    expect((await POST(post({ run: "grp/old", action: "stop" }))).status).toBe(404);
  });
  it("503 without the runs root", async () => {
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", "");
    expect((await POST(post({ run: "grp/old", action: "stop" }))).status).toBe(503);
  });
  it("400 for a bad body", async () => {
    for (const b of ["not json", "[]", "null", { run: "grp/old" }, { action: "stop" }, { run: "../x", action: "stop" }, { run: "grp/old", action: "kill" }, { run: 5, action: "stop" }]) {
      expect((await POST(post(b))).status).toBe(400);
    }
  });
  it("S6: content-length must be present and at most 1 KB, and the read is capped even when it lies", async () => {
    const noLength = new Request(U, { method: "POST", headers: H, body: JSON.stringify({ run: "grp/old", action: "stop" }) });
    expect((await POST(noLength)).status).toBe(400);
    expect((await POST(post("x".repeat(2000)))).status).toBe(413);
    const lying = post(JSON.stringify({ run: "grp/old", action: "stop", pad: "x".repeat(5000) }), H, 40);
    expect((await POST(lying)).status).toBe(400);
  });
  it("404 for a run the server does not list", async () => {
    expect((await POST(post({ run: "grp/none", action: "stop" }))).status).toBe(404);
  });
  it("stop on a live run writes the request and answers ControlResponse", async () => {
    const res = await POST(post({ run: "grp/live", action: "stop", extra: "ignored" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, action: "stop", phase: "stopping" });
    const file = path.join(root, "grp/live/state/control/stop.json");
    expect(JSON.parse(fs.readFileSync(file, "utf8")).by).toBe("console");
  });
  it("pause on a live version 2 run writes pause.json and answers pausing", async () => {
    const res = await POST(post({ run: "grp/live2", action: "pause" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, action: "pause", phase: "pausing", note: expect.stringContaining("Pause requested") });
    expect(JSON.parse(fs.readFileSync(path.join(root, "grp/live2/state/control/pause.json"), "utf8")).by).toBe("console");
  });
  it("pause is refused with 409 for a version 1 run, a stopped run and a second request", async () => {
    expect((await POST(post({ run: "grp/live", action: "pause" }))).status).toBe(409);
    expect((await POST(post({ run: "grp/old", action: "pause" }))).status).toBe(409);
    expect((await POST(post({ run: "grp/live2", action: "pause" }))).status).toBe(200);
    expect((await POST(post({ run: "grp/live2", action: "pause" }))).status).toBe(409);
  });
  it("400 for an unknown action such as Pause in capitals", async () => {
    expect((await POST(post({ run: "grp/live2", action: "PAUSE" }))).status).toBe(400);
    expect((await POST(post({ run: "grp/live2", action: "pausing" }))).status).toBe(400);
  });
  it("409 ControlError when stop is refused", async () => {
    const res = await POST(post({ run: "grp/old", action: "stop" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ detail: null, error: expect.any(String) });
  });
  it("a resume body takes an optional upload object of exactly two booleans, nothing else", async () => {
    for (const upload of [{ on: true }, { on: "yes", removeLocal: false }, { on: true, removeLocal: false, x: 1 }, null, [], "on"]) {
      expect((await POST(post({ run: "grp/old", action: "resume", upload }))).status).toBe(400);
    }
    expect((await POST(post({ run: "grp/old", action: "resume", upload: { on: false, removeLocal: false } }))).status).toBe(409);
    expect((await POST(post({ run: "grp/old", action: "resume", sha: "a" }))).status).toBe(400);
  });
  it("409 with the blocker sentence when resume is refused (nothing is started)", async () => {
    const res = await POST(post({ run: "grp/old", action: "resume" }));
    expect(res.status).toBe(409);
    const j = await res.json();
    expect(j.error).toContain("older driver code");
    expect(fs.existsSync(path.join(root, "grp/old/state/control"))).toBe(false);
  });
  it("start needs a 64 lower-case hex sha; any other action rejects a sha", async () => {
    const good = "a".repeat(64);
    const at = "2026-12-10T23:10:00.000000+00:00";
    for (const sha of [undefined, "", "abc", "A".repeat(64), good + "0", 5, null]) expect((await POST(post({ run: "grp/old", action: "start", sha, startedAt: at, token: good }))).status).toBe(400);
    for (const startedAt of [undefined, "", "yesterday", at + "x".repeat(10), 5, null, "2026-12-10 23:10:00"]) expect((await POST(post({ run: "grp/old", action: "start", sha: good, startedAt, token: good }))).status).toBe(400);
    for (const token of [undefined, "", "abc", "A".repeat(64), good + "0", 5, null]) expect((await POST(post({ run: "grp/old", action: "start", sha: good, startedAt: at, token }))).status).toBe(400);
    for (const action of ["stop", "pause", "resume", "plan"]) {
      expect((await POST(post({ run: "grp/old", action, token: good }))).status).toBe(400);
      expect((await POST(post({ run: "grp/old", action, sha: good }))).status).toBe(400);
      expect((await POST(post({ run: "grp/old", action, startedAt: at }))).status).toBe(400);
    }
    expect((await POST(post({ run: "grp/old", action: "plan", sha: null }))).status).toBe(400);
  });
  it("start with a good sha and plan are refused with 409 when the run cannot start (nothing written)", async () => {
    const start = await POST(post({ run: "grp/old", action: "start", sha: "a".repeat(64), startedAt: "2026-12-10T23:10:00.000000+00:00", token: "c".repeat(64) }));
    expect(start.status).toBe(409);
    const plan = await POST(post({ run: "grp/old", action: "plan" }));
    expect(plan.status).toBe(409);
    expect(await plan.json()).toMatchObject({ detail: null, error: expect.stringContaining("older driver code") });
    expect((await POST(post({ run: "grp/none", action: "plan" }))).status).toBe(404);
    expect(fs.existsSync(path.join(root, "grp/old/state/control"))).toBe(false);
  });
});

describe("the control route with upload settings", () => {
  const MARK = "s3://MARKBUCKET-9f3a/MARKPREFIX-77b";
  const ARGV = (...up: string[]): string[] => ["--out-root", "/x/run", "--worklist", "/x/wl.csv", ...up, "--", "--read-stats"];
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("PLAYBOOK_PUSH_ROOT", MARK);
    vi.stubEnv("AWS_PROFILE", "MARKPROFILE-12");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    const launch = (argv: string[]) => ({ python: "/nope/python", script: "/nope/batch_us.py", cwd: "/nope", argv, env: { CD_UPLOAD: "none" }, secretEnv: [] });
    makeRun(root, "grp/bare", { run: runFileJson({ host: "no-such-host", toRun: [K1], control: { version: 1 }, launch: launch(ARGV("--push-root", "--delete-local-after-push")) }) });
    makeRun(root, "grp/hidden", { run: runFileJson({ host: "no-such-host", toRun: [K1], control: { version: 1 }, launch: launch(ARGV("--push-root", "<redacted>")) }) });
  });
  const bodies = (run: string): Record<string, unknown>[] => [
    { run, action: "plan" }, { run, action: "resume" }, { run, action: "start", sha: "a".repeat(64), startedAt: "2026-12-10T23:10:00.000000+00:00", token: "c".repeat(64) },
    { run, action: "rerunPlan", keys: [K1], from: "qc" }, { run, action: "rerun", keys: [K1], from: "qc", token: "b".repeat(64) },
  ];
  it("no answer carries the push root, its bucket or the profile; a bare upload start is refused only for its other facts", async () => {
    for (const run of ["grp/bare", "grp/hidden"]) {
      for (const b of bodies(run)) {
        const res = await POST(post(b));
        const text = await res.text();
        expect(res.status, JSON.stringify(b)).toBe(409);
        for (const m of ["MARKBUCKET", "MARKPREFIX", "MARKPROFILE", "s3:"]) expect(text).not.toContain(m);
      }
    }
  });
  it("an upload value hidden by the driver gets the terminal sentence", async () => {
    const res = await POST(post({ run: "grp/hidden", action: "resume" }));
    expect(await res.json()).toEqual({ error: "This run uploads with settings given in the terminal (--push-root). Resume it from the terminal.", detail: null });
  });
});
