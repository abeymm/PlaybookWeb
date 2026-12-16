import { describe, it, expect } from "vitest";
import {
  buildRerunSpec, childEnv, NO_PUSH_ROOT, parseLaunchArgv, pushRootSet, resumeBlocker, startBlocker, uploadOf, type ControlFacts,
} from "../control";
import { parseRunFile, type LaunchRecord, type RunFile } from "../runfile";
import { planEnv } from "../controlServer";
import { runFileJson } from "./helpers";

const SCRIPT = "/PB/Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py";
const HEAD = ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "/PB/db", "--stages", "seed"];
const LAUNCH = {
  python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train", argv: [...HEAD, "--", "--read-stats"],
  env: { CD_UPLOAD: "none", PATH: "/usr/bin" } as Record<string, string>, secretEnv: [] as string[],
};
const withArgv = (...extra: string[]): Record<string, unknown> => ({ argv: [...HEAD, ...extra, "--", "--read-stats"] });
const mkRun = (launch: Record<string, unknown> = {}): RunFile =>
  parseRunFile(runFileJson({ control: { version: 1 }, launch: { ...LAUNCH, ...launch }, worklist: { path: "/PB/wl.csv", sha256: "abc" } })) as RunFile;
const facts = (env: Record<string, string | undefined> = { PLAYBOOK_PUSH_ROOT: "s3://b/p" }): ControlFacts => ({
  runDir: "/real/run", allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: env,
  exists: () => true, realpath: (p) => p, worklistSha256: () => "abc", secretAvailable: () => true,
});
const T = (f: string): string => `This run uploads with settings given in the terminal (${f}). Resume it from the terminal.`;
const NO_UPLOAD = "This start removes local files without an upload.";

describe("parseLaunchArgv: upload flags", () => {
  const up = (...extra: string[]) => {
    const p = parseLaunchArgv([...HEAD, ...extra, "--", "--read-stats"]);
    if (typeof p === "string") throw new Error(p);
    return p.upload;
  };
  it("no flag: upload off", () => expect(up()).toEqual({ on: false, removeLocal: false }));
  it("a bare --push-root before another flag, before the separator, or at the end", () => {
    expect(up("--push-root")).toEqual({ on: true, removeLocal: false });
    expect(up("--push-root", "--delete-local-after-push")).toEqual({ on: true, removeLocal: true });
    expect(parseLaunchArgv(["--push-root", ...HEAD, "--", "--read-stats"])).toMatchObject({ upload: { on: true } });
    expect(parseLaunchArgv([...HEAD, "--push-root"])).toMatchObject({ upload: { on: true } });
  });
  it("--delete-local-after-push needs --push-root", () => {
    expect(parseLaunchArgv([...HEAD, "--delete-local-after-push", "--", "--read-stats"])).toBe(NO_UPLOAD);
  });
  it.each([
    ["a value", ["--push-root", "s3://b/p"], "--push-root"],
    ["<redacted>", ["--push-root", "<redacted>"], "--push-root"],
    ["=value", ["--push-root=s3://b/p"], "--push-root"],
    ["profile", ["--push-root", "--push-profile", "x"], "--push-profile"],
    ["region", ["--push-root", "--push-region", "x"], "--push-region"],
    ["storage class", ["--push-root", "--push-storage-class", "STANDARD"], "--push-storage-class"],
    ["dry run", ["--push-root", "--push-dry-run"], "--push-dry-run"],
    ["abbreviation of push-root", ["--push-ro"], "--push-ro"],
    ["--push", ["--push"], "--push"],
    ["abbreviation of delete", ["--push-root", "--delete-local"], "--delete-local"],
    ["delete with a value", ["--push-root", "--delete-local-after-push=1"], "--delete-local-after-push"],
  ])("refused: %s", (_n, extra, flag) => {
    expect(parseLaunchArgv([...HEAD, ...extra, "--", "--read-stats"])).toBe(T(flag));
  });
  it("a flag given twice is refused with the usual sentence", () => {
    expect(parseLaunchArgv([...HEAD, "--push-root", "--delete-local-after-push", "--delete-local-after-push"])).toContain("given twice");
    expect(parseLaunchArgv([...HEAD, "--push-root", "--push-root"])).toContain("given twice");
  });
  it("an upload flag after the separator is not allowed", () => {
    expect(typeof parseLaunchArgv([...HEAD, "--", "--push-root"])).toBe("string");
  });
});

describe("the blockers and an upload start", () => {
  it("a bare upload start passes both blockers when the console has the root", () => {
    expect(resumeBlocker(mkRun(withArgv("--push-root", "--delete-local-after-push")), facts())).toBeNull();
    expect(startBlocker(mkRun(withArgv("--push-root")), facts())).toBeNull();
  });
  it("<redacted> after --push-root gets the terminal sentence, not the hidden value one", () => {
    expect(resumeBlocker(mkRun(withArgv("--push-root", "<redacted>")), facts())).toBe(T("--push-root"));
    expect(startBlocker(mkRun(withArgv("--push-root", "<redacted>")), facts())).toBe(T("--push-root"));
  });
  it("another hidden value still gets the hidden value sentence", () => {
    expect(resumeBlocker(mkRun(withArgv("--id-secret", "<redacted>")), facts())).toContain("holds a hidden value");
  });
  it("without PLAYBOOK_PUSH_ROOT in the console: refused, with no value in the sentence", () => {
    const s = "This run uploads finished courses, and upload is not set up on this console. Set PLAYBOOK_PUSH_ROOT where the console is started.";
    expect(NO_PUSH_ROOT).toBe(s);
    for (const env of [{}, { PLAYBOOK_PUSH_ROOT: "" }]) {
      expect(resumeBlocker(mkRun(withArgv("--push-root")), facts(env))).toBe(s);
      expect(startBlocker(mkRun(withArgv("--push-root")), facts(env))).toBe(s);
    }
  });
  it("a start without upload does not need the root", () => expect(resumeBlocker(mkRun(), facts({}))).toBeNull());
  it("pushRootSet and uploadOf", () => {
    expect(pushRootSet({ PLAYBOOK_PUSH_ROOT: "x" })).toBe(true);
    expect(pushRootSet({ PLAYBOOK_PUSH_ROOT: "" })).toBe(false);
    expect(pushRootSet({})).toBe(false);
    expect(uploadOf(mkRun(withArgv("--push-root", "--delete-local-after-push")).launch as LaunchRecord)).toEqual({ on: true, removeLocal: true });
    expect(uploadOf(mkRun().launch as LaunchRecord)).toEqual({ on: false, removeLocal: false });
    expect(uploadOf({ ...LAUNCH, argv: ["--nope"] })).toEqual({ on: false, removeLocal: false });
  });
});

describe("environment of the children", () => {
  const base = { HOME: "/h", PATH: "/web/bin", AWS_PROFILE: "mine", AWS_REGION: "r1", PLAYBOOK_PUSH_ROOT: "s3://b/p", PLAYBOOK_PUSH_STORAGE_CLASS: "STANDARD_IA" };
  const l = LAUNCH as LaunchRecord;
  const UP = { on: true, removeLocal: false };
  it("without upload both stay cleared", () => {
    const e = childEnv(base, l, {});
    expect(e.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(e.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
    expect(e.AWS_PROFILE).toBe("mine");
  });
  it("with upload the root and an allowed class come from the console", () => {
    const e = childEnv(base, l, {}, UP);
    expect(e).toMatchObject({ PLAYBOOK_PUSH_ROOT: "s3://b/p", PLAYBOOK_PUSH_STORAGE_CLASS: "STANDARD_IA", AWS_PROFILE: "mine", CD_UPLOAD: "none" });
  });
  it.each(["STANDARD", "STANDARD_IA", "GLACIER_IR"])("class %s is passed", (c) => {
    expect(childEnv({ ...base, PLAYBOOK_PUSH_STORAGE_CLASS: c }, l, {}, UP).PLAYBOOK_PUSH_STORAGE_CLASS).toBe(c);
  });
  it.each(["DEEP_ARCHIVE", "standard", "", "STANDARD ", "GLACIER_IR;x"])("class %j is dropped", (c) => {
    expect(childEnv({ ...base, PLAYBOOK_PUSH_STORAGE_CLASS: c }, l, {}, UP).PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
  });
  it("with upload but no root in the console: no root", () => {
    expect(childEnv({ HOME: "/h" }, l, {}, UP).PLAYBOOK_PUSH_ROOT).toBeUndefined();
  });
  it("the plan child of an upload start gets the root and no AWS value; a tool child never gets it", () => {
    const e = planEnv(base, l, UP);
    expect(e.PLAYBOOK_PUSH_ROOT).toBe("s3://b/p");
    expect(Object.keys(e).some((n) => n.startsWith("AWS_"))).toBe(false);
    expect(e.PYTHONDONTWRITEBYTECODE).toBe("1");
    const tool = planEnv(base, l);
    expect(tool.PLAYBOOK_PUSH_ROOT).toBeUndefined();
    expect(tool.PLAYBOOK_PUSH_STORAGE_CLASS).toBeUndefined();
  });
});

describe("buildRerunSpec keeps the upload flags", () => {
  it("before the separator, with the two run-again flags", () => {
    const l = mkRun(withArgv("--push-root", "--delete-local-after-push")).launch as LaunchRecord;
    const spec = buildRerunSpec(l, { python: "/p", script: "/s", cwd: "/c" }, ["k1"], "qc", true);
    const cut = spec.args.indexOf("--");
    const head = spec.args.slice(0, cut);
    expect(head).toEqual(expect.arrayContaining(["--push-root", "--delete-local-after-push", "--plan", "--only-keys", "k1", "--rerun-from", "qc"]));
    expect(spec.args.slice(cut)).toEqual(["--", "--read-stats"]);
  });
});
