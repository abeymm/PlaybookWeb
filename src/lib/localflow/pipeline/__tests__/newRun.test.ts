import { describe, it, expect } from "vitest";
import { startBlocker, type ControlFacts } from "../control";
import {
  composeLaunch, createToolSentence, describeSettings, LIST_EXISTS, STALE_CHECK, newRunToken, segmentProblem, workersProblem, RESERVED_NAMES, TOO_OLD, NOT_EMPTY, TOOL_FAILED,
} from "../newRun";
import { parseRunFile, type LaunchRecord, type RunFile } from "../runfile";
import { runFileJson } from "./helpers";

const SCRIPT = "/PB/Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py";
const LAUNCH: LaunchRecord = {
  python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train",
  argv: ["--out-root", "/PB/runs/old", "--worklist", "/PB/runs/private/worklist-old.csv", "--db-dir", "/PB/db", "--workers", "2", "--limit", "5", "--shards", "1/4", "--stages", "seed,generate,cutout", "--cutout", "--timeout-min", "90", "--", "--read-stats", "--green-model", "/PB/Train/models/m.pt"],
  env: { CD_UPLOAD: "none", PATH: "/usr/bin", CLOUD_SOURCES_NAIP_YEAR: "2022" }, secretEnv: [],
};
const TO = { outRoot: "/PB/runs/grp/new", worklist: "/PB/runs/grp/private/worklist-new.csv", workers: 4, upload: false, removeLocal: false };
const mk = (over: Partial<LaunchRecord> = {}): LaunchRecord => ({ ...LAUNCH, ...over });
const ok = (l: LaunchRecord, to = TO): LaunchRecord => {
  const r = composeLaunch(l, to);
  if (typeof r === "string") throw new Error(r);
  return r;
};

describe("composeLaunch", () => {
  it("replaces the three values and removes --limit and --shards", () => {
    expect(ok(LAUNCH).argv).toEqual([
      "--out-root", TO.outRoot, "--worklist", TO.worklist, "--db-dir", "/PB/db", "--workers", "4", "--stages", "seed,generate,cutout", "--cutout", "--timeout-min", "90",
      "--", "--read-stats", "--green-model", "/PB/Train/models/m.pt",
    ]);
  });
  it("copies python, script, cwd, env and secretEnv untouched", () => {
    const l = mk({ secretEnv: ["GOLFAPI_KEY"] });
    const r = ok(l);
    expect([r.python, r.script, r.cwd, r.env, r.secretEnv]).toEqual([l.python, l.script, l.cwd, l.env, l.secretEnv]);
    expect(r.env).not.toBe(l.env);
  });
  it("inserts --workers in the driver part, before --, when the template has none", () => {
    const argv = ["--out-root", "/x", "--worklist", "/y", "--", "--read-stats"];
    const r = ok(mk({ argv }));
    expect(r.argv).toEqual(["--out-root", TO.outRoot, "--worklist", TO.worklist, "--workers", "4", "--", "--read-stats"]);
  });
  it("handles the --flag=value form and leaves the part after -- untouched", () => {
    const argv = ["--out-root=/x", "--worklist=/y", "--workers=9", "--limit=3", "--", "--green-model", "/PB/Train/m.pt"];
    const r = ok(mk({ argv }));
    expect(r.argv).toEqual([`--out-root=${TO.outRoot}`, `--worklist=${TO.worklist}`, "--workers=4", "--", "--green-model", "/PB/Train/m.pt"]);
  });
  it("does not change the template record", () => {
    const l = mk();
    const before = JSON.stringify(l);
    ok(l);
    expect(JSON.stringify(l)).toBe(before);
  });
  it("refuses an argv the allowlist refuses", () => {
    for (const argv of [["--nope", "1"], ["--out-root", "/x", "--push-root=/y"], ["--workers", "99"], ["--out-root", "/x", "--out-root", "/y"]]) {
      expect(typeof composeLaunch(mk({ argv }), TO)).toBe("string");
    }
  });
  it("the result passes the launch check for the new folder", () => {
    const run = parseRunFile(runFileJson({ control: { version: 1 }, launch: ok(LAUNCH) })) as RunFile;
    const facts: ControlFacts = {
      runDir: TO.outRoot, allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: {},
      exists: () => true, realpath: (p) => p, worklistSha256: () => "abc", secretAvailable: () => true,
    };
    expect(startBlocker(run, facts)).toBeNull();
    expect(startBlocker(run, { ...facts, runDir: "/PB/runs/old" })).toBe("The recorded --out-root is not this run folder.");
  });
});

describe("composeLaunch: upload", () => {
  const HEAD = ["--out-root", "/PB/runs/old", "--worklist", "/PB/runs/private/worklist-old.csv", "--db-dir", "/PB/db"];
  const argvOf = (l: LaunchRecord, to: Partial<typeof TO>) => ok(l, { ...TO, ...to }).argv;
  const has = (l: LaunchRecord, to: Partial<typeof TO>, flag: string) => argvOf(l, to).slice(0, argvOf(l, to).indexOf("--")).includes(flag);
  const up = mk({ argv: [...HEAD, "--push-root", "--delete-local-after-push", "--", "--read-stats"] });
  it("a template without upload: the form's choice is added before the separator", () => {
    expect(argvOf(LAUNCH, { upload: true })).toEqual(expect.arrayContaining(["--push-root"]));
    expect(has(LAUNCH, { upload: true }, "--push-root")).toBe(true);
    expect(has(LAUNCH, { upload: true }, "--delete-local-after-push")).toBe(false);
    expect(has(LAUNCH, { upload: true, removeLocal: true }, "--delete-local-after-push")).toBe(true);
  });
  it("a template with upload is a valid source; the new argv is exactly what the form chose", () => {
    expect(has(up, { upload: true, removeLocal: true }, "--push-root")).toBe(true);
    expect(has(up, { upload: true, removeLocal: true }, "--delete-local-after-push")).toBe(true);
    expect(has(up, { upload: true, removeLocal: false }, "--delete-local-after-push")).toBe(false);
    expect(has(up, {}, "--push-root")).toBe(false);
    expect(has(up, {}, "--delete-local-after-push")).toBe(false);
  });
  it("each flag appears once, bare, and the tail is untouched", () => {
    const a = argvOf(up, { upload: true, removeLocal: true });
    expect(a.filter((t) => t === "--push-root")).toHaveLength(1);
    expect(a.filter((t) => t === "--delete-local-after-push")).toHaveLength(1);
    expect(a.slice(a.indexOf("--"))).toEqual(["--", "--read-stats"]);
    expect(a[a.indexOf("--push-root") + 1]).not.toBe(TO.outRoot);
  });
  it("without a separator the flags still land in the driver part", () => {
    const l = mk({ argv: ["--out-root", "/x", "--worklist", "/y"] });
    expect(argvOf(l, { upload: true, removeLocal: true })).toEqual(["--out-root", TO.outRoot, "--worklist", TO.worklist, "--workers", "4", "--push-root", "--delete-local-after-push"]);
  });
  it("removing local files needs the upload", () => {
    expect(composeLaunch(LAUNCH, { ...TO, upload: false, removeLocal: true })).toBe("This start removes local files without an upload.");
  });
  it("the result passes the launch check when the console has the root, and not without it", () => {
    const run = parseRunFile(runFileJson({ control: { version: 1 }, launch: ok(up, { ...TO, upload: true, removeLocal: true }) })) as RunFile;
    const facts: ControlFacts = {
      runDir: TO.outRoot, allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: { PLAYBOOK_PUSH_ROOT: "x" },
      exists: () => true, realpath: (p) => p, worklistSha256: () => "abc", secretAvailable: () => true,
    };
    expect(startBlocker(run, facts)).toBeNull();
    expect(startBlocker(run, { ...facts, serverEnv: {} })).toContain("upload is not set up on this console");
  });
});

describe("segment and workers rules", () => {
  it.each(["a", "Run-1", "a.b_c", "x".repeat(64)])("accepts %s", (v) => expect(segmentProblem(v, "name")).toBeNull());
  it.each(["", "..", "a..b", "a/b", "-a", ".a", "a b", "x".repeat(65), "a\0b", "é"])("refuses %j", (v) => expect(typeof segmentProblem(v, "name")).toBe("string"));
  it("refuses every reserved name in any case, for name and folder", () => {
    for (const n of RESERVED_NAMES) {
      expect(typeof segmentProblem(n, "name")).toBe("string");
      expect(typeof segmentProblem(n.toUpperCase(), "folder")).toBe("string");
    }
    expect([...RESERVED_NAMES].sort()).toEqual(["logs", "private", "runs", "state"]);
  });
  it("workers: a whole number inside the launch rule", () => {
    expect(workersProblem(1)).toBeNull();
    expect(workersProblem(16)).toBeNull();
    for (const v of [0, 17, 1.5, -1, "2", null, NaN, 1e21]) expect(typeof workersProblem(v)).toBe("string");
  });
});

describe("newRunToken", () => {
  const T = ["grp/old", "2026-12-10T23:10:00Z", LAUNCH, "grp/new", 4, false, false] as const;
  const tok = (...a: Parameters<typeof newRunToken>) => newRunToken(...a);
  it("is 64 hex and stable (key order of the launch does not matter)", () => {
    expect(tok(...T)).toMatch(/^[0-9a-f]{64}$/);
    const reordered = { secretEnv: LAUNCH.secretEnv, env: { PATH: "/usr/bin", CLOUD_SOURCES_NAIP_YEAR: "2022", CD_UPLOAD: "none" }, argv: LAUNCH.argv, cwd: LAUNCH.cwd, script: LAUNCH.script, python: LAUNCH.python };
    expect(tok("grp/old", T[1], reordered, "grp/new", 4, false, false)).toBe(tok(...T));
  });
  it("changes with the start time, launch, new run id, workers and template", () => {
    const base = tok(...T);
    expect(tok(T[0], "2026-12-11T00:00:00Z", T[2], T[3], T[4], false, false)).not.toBe(base);
    expect(tok(T[0], T[1], mk({ argv: [...LAUNCH.argv, "--allow-partial-greens"] }), T[3], T[4], false, false)).not.toBe(base);
    expect(tok(T[0], T[1], T[2], "grp/other", T[4], false, false)).not.toBe(base);
    expect(tok(T[0], T[1], T[2], "other", T[4], false, false)).not.toBe(base);
    expect(tok(T[0], T[1], T[2], T[3], 5, false, false)).not.toBe(base);
    expect(tok("grp/else", T[1], T[2], T[3], T[4], false, false)).not.toBe(base);
  });
  it("binds both upload choices: each of the four combinations gives its own token", () => {
    const all = [[false, false], [true, false], [true, true]].map(([u, r]) => tok(T[0], T[1], T[2], T[3], T[4], u, r));
    expect(new Set(all).size).toBe(3);
    expect(tok(T[0], T[1], T[2], T[3], T[4], false, true)).not.toBe(all[0]);
  });
});

describe("describeSettings", () => {
  const run = (over: Record<string, unknown> = {}): RunFile => parseRunFile(runFileJson({ optionalStages: ["cutout"], defaultStages: ["seed", "generate"], ...over })) as RunFile;
  it("reads steps, optional steps, time limit, picture year and what is not copied", () => {
    expect(describeSettings(run(), LAUNCH)).toEqual({ steps: ["seed", "generate", "cutout"], timeoutMin: 90, pictureYear: "2022", notCopied: ["limit", "shards"] });
  });
  it("falls back to the run's default steps; null when absent", () => {
    const l = mk({ argv: ["--out-root", "/x", "--worklist", "/y"], env: { CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "20x2" } });
    expect(describeSettings(run(), l)).toEqual({ steps: ["seed", "generate"], timeoutMin: null, pictureYear: null, notCopied: [] });
  });
  it("steps are ONE ordered list: --stages plus a step switched on by its own flag, in the run's step order, no duplicate", () => {
    const l = (argv: string[]) => mk({ argv: ["--out-root", "/x", ...argv] });
    expect(describeSettings(run(), l(["--stages", "generate,seed", "--cutout"])).steps).toEqual(["seed", "generate", "cutout"]);
    expect(describeSettings(run(), l(["--stages", "seed,cutout", "--cutout"])).steps).toEqual(["seed", "cutout"]);
    expect(describeSettings(run({ stageOrder: [] }), l(["--stages", "seed,generate"])).steps).toEqual(["seed", "generate"]);
  });
  it("drops step names that are not known", () => {
    expect(describeSettings(run({ defaultStages: ["seed", "../evil"], optionalStages: ["x/y"] }), mk({ argv: ["--out-root", "/x"] })).steps).toEqual(["seed"]);
  });
});

describe("createToolSentence (the list tool's answer)", () => {
  const r = (over: Partial<{ code: number | null; stdout: string; stderr: string; timedOut: boolean; overflow: boolean }> = {}) => ({ code: 0, stdout: "", stderr: "", timedOut: false, overflow: false, ...over });
  const sentence = (x: Parameters<typeof createToolSentence>[0], retry = false) => createToolSentence(x, retry);
  const good = JSON.stringify({ created: true, reused: false, rows: 0 }) + "\n";
  it("success: created or reused", () => {
    expect(sentence(r({ stdout: good }))).toBeNull();
    expect(sentence(r({ stdout: JSON.stringify({ created: false, reused: true, rows: 0 }) }), true)).toBeNull();
  });
  it("reused: a list of another run must never be shared; only a retry (a leftover) may reuse its list", () => {
    const reused = r({ stdout: JSON.stringify({ created: false, reused: true, rows: 0 }) });
    expect(sentence(reused, false)).toBe(LIST_EXISTS);
    expect(sentence(reused, true)).toBeNull();
    expect(sentence(r({ stdout: good }), false)).toBeNull();
  });
  it("the stale-check sentence is its own", () => expect(STALE_CHECK).toBe("Something changed since the check. Check again."));
  it("already exists and is not empty", () => {
    expect(sentence(r({ code: 2, stderr: "worklist_tool refused: work list already exists and is not empty\n" }))).toBe(NOT_EMPTY);
  });
  it.each(["work list path must be absolute and end in .csv", "work list path must not be a link", "something else"])("a refusal %j gives the fixed failure sentence", (reason) => {
    expect(sentence(r({ code: 2, stderr: `worklist_tool refused: ${reason}\n` }))).toBe(TOOL_FAILED);
  });
  it("an older tool without create: usage error with invalid choice", () => {
    expect(sentence(r({ code: 2, stderr: "usage: worklist_tool [-h] {search,add}\nworklist_tool: error: argument cmd: invalid choice: 'create'\n" }))).toBe(TOO_OLD);
  });
  it("anything else gives the fixed failure sentence and never the tool's text", () => {
    const cases = [
      r({ code: 1, stderr: "boom /Users/x" }), r({ code: null }), r({ timedOut: true, code: null }), r({ overflow: true }),
      r({ stdout: "not json" }), r({ stdout: good + good }), r({ stdout: JSON.stringify({ created: true, reused: false, rows: 3 }) }),
      r({ stdout: JSON.stringify({ created: "yes", reused: false, rows: 0 }) }), r({ code: 3, stderr: "worklist_tool refused: work list already exists and is not empty" }),
    ];
    for (const c of cases) expect(sentence(c)).toBe(TOOL_FAILED);
  });
});
