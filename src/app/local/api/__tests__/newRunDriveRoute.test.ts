import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { POST } from "../pipeline/newrun/route";
import { POST as controlPOST } from "../pipeline/control/route";
import { GET as runsGET } from "../pipeline/runs/route";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";
import { K1, makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";

const U = "http://localhost:3000/local/api/pipeline/newrun";
const H = { host: "localhost:3000", origin: "http://localhost:3000", "content-type": "application/json" };
const post = (body: unknown): Request => {
  const text = JSON.stringify(body);
  return new Request(U, { method: "POST", headers: { ...H, "content-length": String(Buffer.byteLength(text)) }, body: text });
};
const plan = (extra: Record<string, unknown> = {}) => ({ action: "plan", template: "grp/old", name: "n1", folder: "grp", workers: 2, ...extra });
const create = (extra: Record<string, unknown> = {}) => ({ action: "create", template: "grp/old", name: "n1", folder: "grp", workers: 2, token: "a".repeat(64), ...extra });
const getRuns = async (): Promise<string> => (await runsGET(new Request("http://localhost:3000/local/api/pipeline/runs", { headers: { host: "localhost:3000" } }))).text();

afterEach(() => vi.unstubAllEnvs());

describe("the drive in the newrun and runs routes", () => {
  let root: string;
  beforeEach(() => {
    resetPipelineCaches();
    vi.stubEnv("NODE_ENV", "development");
    root = tempRoot();
    vi.stubEnv("LOCAL_PIPELINE_RUNS_ROOT", root);
    makeRun(root, "grp/old", { run: runFileJson({ host: "no-such-host", workers: 3, toRun: [K1] }) });
  });

  it("drive must be a real boolean", async () => {
    for (const b of [plan({ drive: "yes" }), plan({ drive: 1 }), plan({ drive: null }), plan({ drive: [] }), create({ drive: "true" })]) {
      expect((await POST(post(b))).status, JSON.stringify(b)).toBe(400);
    }
  });
  it("drive with upload or with removeLocal is a 400 with the plain sentence", async () => {
    for (const b of [plan({ drive: true, upload: true }), plan({ drive: true, removeLocal: true }), plan({ drive: true, upload: true, removeLocal: true }), create({ drive: true, upload: true })]) {
      const res = await POST(post(b));
      expect(res.status, JSON.stringify(b)).toBe(400);
      expect(await res.json()).toEqual({ error: "Choose the upload or the drive, not both.", detail: null });
    }
  });
  it("a real boolean drive reaches the server checks (409 here: this template cannot be copied)", async () => {
    for (const b of [plan({ drive: true }), plan({ drive: false }), create({ drive: true })]) expect((await POST(post(b))).status, JSON.stringify(b)).toBe(409);
  });
  it("the runs answer carries driveReady and a reason only; the folder never appears", async () => {
    const dir = path.join(root, "driveMARK-1");
    fs.mkdirSync(dir);
    vi.stubEnv("PLAYBOOK_DRIVE_ROOT", dir);
    const ready = await getRuns();
    expect(JSON.parse(ready)).toMatchObject({ driveReady: true, driveReason: null });
    expect(ready).not.toContain("driveMARK");
    vi.stubEnv("PLAYBOOK_DRIVE_ROOT", path.join(root, "driveMARK-2-not-there"));
    const missing = await getRuns();
    expect(JSON.parse(missing)).toMatchObject({ driveReady: false, driveReason: "missing" });
    expect(missing).not.toContain("driveMARK");
    vi.stubEnv("PLAYBOOK_DRIVE_ROOT", "");
    expect(JSON.parse(await getRuns())).toMatchObject({ driveReady: false, driveReason: "unset" });
    vi.stubEnv("PLAYBOOK_DRIVE_ROOT", "relative/dir");
    expect(JSON.parse(await getRuns())).toMatchObject({ driveReady: false, driveReason: "invalid" });
  });
  it("a resume body may carry drive as a boolean next to on and removeLocal", async () => {
    const send = async (upload: unknown) => {
      const text = JSON.stringify({ run: "grp/old", action: "resume", upload });
      return controlPOST(new Request("http://localhost:3000/local/api/pipeline/control", { method: "POST", headers: { ...H, "content-length": String(Buffer.byteLength(text)) }, body: text }));
    };
    for (const u of [{ on: true, removeLocal: true, drive: "yes" }, { on: true, removeLocal: true, drive: 1 }, { on: true, drive: true }]) expect((await send(u)).status, JSON.stringify(u)).toBe(400);
    expect((await send({ on: true, removeLocal: true, drive: true })).status).toBe(409);
  });
});
