import { describe, it, expect, vi } from "vitest";
import {
  buildResumeSpec, checkedPaths, childEnv, controlState, DRIVE_NOT_ATTACHED, NO_DRIVE_ROOT, NO_PUSH_ROOT, resumeBlocker, unfinishedCount, type ControlFacts, type ControlStateInput,
} from "../control";
import { DRIVE_INVALID } from "../newRunText";
import { parseRunFile, type RunFile } from "../runfile";
import { K1, K2, runFileJson } from "./helpers";

const SCRIPT = "/PB/Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py";
const LAUNCH = {
  python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train",
  argv: ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "/PB/db", "--stages", "seed", "--", "--read-stats"],
  env: { CD_UPLOAD: "none", PATH: "/usr/bin" } as Record<string, string>, secretEnv: [] as string[],
};
const mkRun = (launch: Record<string, unknown> | null = {}, over: Record<string, unknown> = {}): RunFile =>
  parseRunFile(runFileJson({ control: { version: 1 }, launch: launch === null ? undefined : { ...LAUNCH, ...launch }, worklist: { path: "/PB/wl.csv", sha256: "abc" }, ...over })) as RunFile;

type FactsOver = Partial<ControlFacts> & { missing?: string[]; real?: Record<string, string> };
function facts(over: FactsOver = {}): ControlFacts {
  const missing = new Set(over.missing ?? []);
  const real = over.real ?? {};
  return {
    runDir: "/real/run", allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: {},
    exists: (p) => !missing.has(p), realpath: (p) => (missing.has(p) ? null : (real[p] ?? p)),
    worklistSha256: () => "abc", secretAvailable: () => true, ...over,
  };
}
const blocker = (launch: Record<string, unknown> | null, f: FactsOver = {}, runOver: Record<string, unknown> = {}) =>
  resumeBlocker(mkRun(launch, runOver), facts(f));
const argvWith = (...extra: string[]): string[] => [...LAUNCH.argv.slice(0, 8), ...extra, ...LAUNCH.argv.slice(8)];

describe("resumeBlocker", () => {
  const NOT_ALLOWED = (f: string) => `The recorded start command has a setting the console does not allow (${f}). Resume it from the terminal.`;
  const UNEXPECTED = "The recorded start command has an unexpected word. Resume it from the terminal.";
  it("a clean launch gives null", () => expect(blocker({})).toBeNull());
  it("1: no launch or old driver", () => {
    const s = "This run was started by older driver code that did not record its start command. Start it again from the terminal with the same folder name.";
    expect(blocker(null)).toBe(s);
    expect(blocker({}, {}, { control: { version: 0 } })).toBe(s);
  });
  it("2: a redacted value", () => {
    expect(blocker({ argv: argvWith("--id-secret", "<redacted>") })).toBe("The recorded start command holds a hidden value, so the console cannot rebuild it. Start it again from the terminal.");
  });
  it("S1: python, script and cwd must be absolute", () => {
    expect(blocker({ python: "venv/bin/python" })).toBe("The recorded start command uses a relative path (python).");
    expect(blocker({ script: "golfapi/batch_us.py" })).toBe("The recorded start command uses a relative path (script).");
    expect(blocker({ cwd: "Train" })).toBe("The recorded start command uses a relative path (working folder).");
  });
  it("S1: a planted relative script with a cwd inside the run folder is refused", () => {
    const l = { script: "../Training/segformer_green/golfapi_pipeline/golfapi/batch_us.py", cwd: "/real/run/state" };
    expect(blocker(l)).toBe("The recorded start command uses a relative path (script).");
  });
  it("3: upload settings given in the terminal, and abbreviations, are refused", () => {
    const T = (f: string) => `This run uploads with settings given in the terminal (${f}). Resume it from the terminal.`;
    expect(blocker({ argv: argvWith("--push-root=/x") })).toBe(T("--push-root"));
    expect(blocker({ argv: argvWith("--push") })).toBe(T("--push"));
    expect(blocker({ argv: argvWith("--delete") })).toBe(T("--delete"));
    expect(blocker({ argv: argvWith("--delete-local-after-push=1") })).toBe(T("--delete-local-after-push"));
  });
  it("4: not a main pass, abbreviations too", () => {
    for (const f of ["--reprocess", "--retry-sidecar", "--summary", "--repro"]) {
      expect(blocker({ argv: argvWith(f) })).toBe(`This start was not a main pass (${f}). The console resumes the main pass only.`);
    }
  });
  it("S3a: only exact allowed flags, abbreviations and unknown flags are refused", () => {
    expect(blocker({ argv: argvWith("--out", "/x") })).toBe(NOT_ALLOWED("--out"));
    expect(blocker({ argv: argvWith("--workl", "/x") })).toBe(NOT_ALLOWED("--workl"));
    expect(blocker({ argv: argvWith("--unknown") })).toBe(NOT_ALLOWED("--unknown"));
    expect(blocker({ argv: argvWith("--cutout=1") })).toBe(NOT_ALLOWED("--cutout"));
    expect(blocker({ argv: argvWith("--BAD$flag") })).toBe(NOT_ALLOWED("unreadable"));
    expect(blocker({ argv: argvWith("--" + "a".repeat(60)) })).toBe(NOT_ALLOWED("unreadable"));
  });
  it("S3a: every listed driver flag is accepted, in both forms", () => {
    const nums = ["--shards", "--limit", "--workers", "--timeout-min", "--max-frame-m"];
    const cols = ["--id-col", "--key-col", "--class-col", "--shard-col"];
    expect(blocker({ argv: argvWith(...nums.flatMap((f) => [f, "3"]), ...cols.flatMap((f) => [f, "col_a"]), "--allow-partial-greens", "--allow-centerline-fallback", "--cutout") })).toBeNull();
    expect(blocker({ argv: argvWith("--limit=5", "--workers=2") })).toBeNull();
  });
  it("S3a: a stray word, a missing value and a doubled flag are refused", () => {
    expect(blocker({ argv: argvWith("stray") })).toBe(UNEXPECTED);
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--stages"] })).toBe(UNEXPECTED);
    expect(blocker({ argv: argvWith("--limit", "1", "--limit=2") })).toBe("The recorded start command has a setting given twice (--limit). Resume it from the terminal.");
    expect(blocker({ argv: argvWith("--cutout", "--cutout") })).toContain("given twice (--cutout)");
  });
  const BAD_VALUE = (f: string) => `The recorded start command has a value the console does not allow (${f}). Resume it from the terminal.`;
  it("L1: numeric driver values are bounded", () => {
    const ok = (f: string, v: string) => blocker({ argv: argvWith(f, v) });
    for (const [f, good, bad] of [
      ["--workers", ["1", "16"], ["0", "17", "1.5", "-1", "x", "", "1e1", "010x"]],
      ["--timeout-min", ["1", "600"], ["0", "601", "2.5", "abc"]],
      ["--limit", ["1", "100000"], ["0", "100001", "-5", "3.0"]],
      ["--max-frame-m", ["1", "0.5", "100000", "12.25"], ["0", "0.0", "100001", "-1", "1.", ".5", "1e3", "NaN"]],
    ] as [string, string[], string[]][]) {
      for (const g of good) expect(ok(f, g)).toBeNull();
      for (const b of bad) expect(ok(f, b)).toBe(BAD_VALUE(f));
    }
    expect(blocker({ argv: argvWith("--workers=99") })).toBe(BAD_VALUE("--workers"));
  });
  it("L1: --shards and the column names have a fixed shape", () => {
    for (const g of ["0", "0,1,2", "1-4", "2/8", "3,5-7"]) expect(blocker({ argv: argvWith("--shards", g) })).toBeNull();
    for (const b of ["a", "-1", ",1", "1;2", "1 2", "0".repeat(65), "$(x)"]) expect(blocker({ argv: argvWith("--shards", b) })).toBe(BAD_VALUE("--shards"));
    for (const f of ["--id-col", "--key-col", "--class-col", "--shard-col"]) {
      for (const g of ["a", "_x1", "Golfapi_Id"]) expect(blocker({ argv: argvWith(f, g) })).toBeNull();
      for (const b of ["1a", "a-b", "a b", "a;b", "", "a".repeat(65)]) expect(blocker({ argv: argvWith(f, b) })).toBe(BAD_VALUE(f));
    }
  });
  it("L2: --stages is a comma list of known stage names, no empty names, no repeats", () => {
    const st = (...v: string[]) => ({ argv: [...LAUNCH.argv.slice(0, 6), ...v, "--", "--read-stats"] });
    const names = "seed,generate,osmfill,greens,tees,elevation,sidecar,trees,cutout,eval,compat,qc,reviewpack";
    expect(blocker(st("--stages", names))).toBeNull();
    expect(blocker(st("--stages=seed"))).toBeNull();
    for (const b of ["", "seed,", ",seed", "seed,,tees", "seed,seed", "evil", "seed,evil", "SEED", "seed tees", "seed;ls"]) {
      expect(blocker(st("--stages", b))).toBe(BAD_VALUE("--stages"));
    }
  });
  it("S3b: the tail takes exact names only", () => {
    const tail = (...t: string[]) => ({ argv: [...LAUNCH.argv.slice(0, 8), "--", ...t] });
    expect(blocker(tail("--read-stats"))).toBeNull();
    expect(blocker(tail("--read"))).toBe(NOT_ALLOWED("--read"));
    expect(blocker(tail("--evil", "x"))).toBe(NOT_ALLOWED("--evil"));
    expect(blocker(tail("--read-stats", "--read-stats"))).toContain("given twice (--read-stats)");
    expect(blocker(tail("word"))).toBe(UNEXPECTED);
    expect(blocker({ argv: [...LAUNCH.argv.slice(0, 8), "--", "--", "x"] })).toBe(NOT_ALLOWED("unreadable"));
  });
  it("S3b: model paths must be absolute and inside a training root; the osm index inside the Playbook root", () => {
    const tail = (...t: string[]) => ({ argv: [...LAUNCH.argv.slice(0, 8), "--", ...t] });
    expect(blocker(tail("--labeler-model", "/PB/Train/m/a.pt", "--green-model=/PB/Train/m/b.pt", "--bunker-model", "/PB/Train/c.pt", "--green-osm-index", "/PB/idx"))).toBeNull();
    expect(blocker(tail("--labeler-model", "m/a.pt"))).toBe("The recorded start command uses a relative path (--labeler-model).");
    expect(blocker(tail("--bunker-model", "/other/a.pt"))).toBe("A recorded model path is outside the Training code folders (--bunker-model).");
    expect(blocker(tail("--green-model", "/PB/Train/x.pt"), { missing: ["/PB/Train/x.pt"] })).toBe("A recorded model path is outside the Training code folders (--green-model).");
    expect(blocker(tail("--green-model", "/PB/Train/l.pt"), { real: { "/PB/Train/l.pt": "/etc/evil.pt" } })).toContain("outside the Training code folders");
    expect(blocker(tail("--green-osm-index", "/elsewhere/idx"))).toBe("A recorded path is outside the Playbook folder (--green-osm-index).");
    expect(blocker(tail("--green-osm-index", "idx"))).toBe("The recorded start command uses a relative path (--green-osm-index).");
  });
  it("5: python must be the allowed one and exist; a link is not resolved", () => {
    expect(blocker({ python: "/other/python" })).toBe("The recorded Python path is not the one the console allows.");
    expect(blocker({ python: "/venv/../venv/bin/python" })).toBeNull();
    expect(blocker({}, { missing: ["/venv/bin/python"] })).toBe("The recorded Python is missing.");
  });
  it("6/S3d: the script must be exactly the batch_us.py of a training root", () => {
    const s = "The recorded driver script is not batch_us.py inside the Training code folders.";
    expect(blocker({}, { missing: [SCRIPT] })).toBe(s);
    expect(blocker({ script: "/PB/Train/segformer_green/golfapi_pipeline/golfapi/other.py" })).toBe(s);
    expect(blocker({ script: "/PB/Train/x/batch_us.py" })).toBe(s);
    expect(blocker({ script: "/PB/Train/.claude/worktrees/w/segformer_green/golfapi_pipeline/golfapi/batch_us.py" })).toBe(s);
    expect(blocker({ script: "/PB/Train-x/segformer_green/golfapi_pipeline/golfapi/batch_us.py" })).toBe(s);
    expect(blocker({}, { real: { [SCRIPT]: "/Else/segformer_green/golfapi_pipeline/golfapi/batch_us.py" } })).toBe(s);
    expect(blocker({ script: "/PB/T2/segformer_green/golfapi_pipeline/golfapi/batch_us.py" }, { trainingRoots: ["/PB/Train", "/PB/T2"] })).toBeNull();
  });
  it("7: cwd must exist", () => {
    expect(blocker({}, { missing: ["/PB/Train"] })).toBe("The recorded working folder is missing.");
  });
  it("8/S3c: one absolute --out-root whose real path is the run folder", () => {
    const s = "The recorded --out-root is not this run folder.";
    expect(blocker({ argv: ["--worklist", "/PB/wl.csv"] })).toBe(s);
    expect(blocker({ argv: ["--out-root", "/a", "--out-root", "/real/run", "--worklist", "/PB/wl.csv"] })).toContain("given twice (--out-root)");
    expect(blocker({ argv: ["--out-root", "/other", "--worklist", "/PB/wl.csv"] })).toBe(s);
    expect(blocker({ argv: ["--out-root", "/gone", "--worklist", "/PB/wl.csv"] }, { missing: ["/gone"] })).toBe(s);
    expect(blocker({ argv: ["--out-root", "run", "--worklist", "/PB/wl.csv"] })).toBe("The recorded start command uses a relative path (--out-root).");
    expect(blocker({ argv: ["--out-root", "/link", "--worklist", "/PB/wl.csv"] }, { real: { "/link": "/real/run" } })).toBeNull();
  });
  it("9/S3c: the work list is absolute, present and inside the Playbook root", () => {
    expect(blocker({ argv: ["--out-root", "/real/run"] })).toBe("The work list file is missing (--worklist).");
    expect(blocker({}, { missing: ["/PB/wl.csv"] })).toBe("The work list file is missing (--worklist).");
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "wl.csv"] })).toBe("The recorded start command uses a relative path (--worklist).");
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "/etc/wl.csv"] })).toBe("A recorded path is outside the Playbook folder (--worklist).");
    expect(blocker({}, { real: { "/PB/wl.csv": "/etc/wl.csv" } })).toBe("A recorded path is outside the Playbook folder (--worklist).");
  });
  it("10/S3c: --db-dir when present is absolute, exists and lies inside the Playbook root", () => {
    expect(blocker({}, { missing: ["/PB/db"] })).toBe("The course database folder is missing (--db-dir).");
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "/PB/wl.csv"] })).toBeNull();
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "db"] })).toBe("The recorded start command uses a relative path (--db-dir).");
    expect(blocker({ argv: ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "/etc"] })).toBe("A recorded path is outside the Playbook folder (--db-dir).");
  });
  it("S3e: CD_UPLOAD must be exactly none", () => {
    const s = "This run did not have uploads switched off (CD_UPLOAD). Resume it from the terminal.";
    expect(blocker({ env: {} })).toBe(s);
    expect(blocker({ env: { CD_UPLOAD: "0" } })).toBe(s);
    expect(blocker({ env: { CD_UPLOAD: "all" } })).toBe(s);
  });
  it("S3e: NAIP year, PATH, AWS_* and other names", () => {
    expect(blocker({ env: { CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "2022" } })).toBeNull();
    const other = (n: string) => `The run used the setting ${n}, which the console does not pass on. Resume it from the terminal.`;
    expect(blocker({ env: { CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "22" } })).toBe(other("CLOUD_SOURCES_NAIP_YEAR"));
    expect(blocker({ env: { CD_UPLOAD: "none", LD_PRELOAD: "/evil" } })).toBe(other("LD_PRELOAD"));
    expect(blocker({ env: { CD_UPLOAD: "none", CD_OTHER: "1" } })).toBe(other("CD_OTHER"));
    expect(blocker({ env: { CD_UPLOAD: "none", "bad name": "1" } })).toBe(other("unreadable"));
    expect(blocker({ env: { CD_UPLOAD: "none", AWS_PROFILE: "p" } }, { serverEnv: { AWS_PROFILE: "p" } })).toBeNull();
    expect(blocker({ env: { CD_UPLOAD: "none", AWS_PROFILE: "p" } }, { serverEnv: { AWS_PROFILE: "q" } })).toBe("The setting AWS_PROFILE differs between the run and the console.");
    expect(blocker({ env: { CD_UPLOAD: "none", AWS_REGION: "us-west-2" } })).toBe("The setting AWS_REGION differs between the run and the console.");
    expect(blocker({}, { serverEnv: { AWS_DEFAULT_REGION: "eu-1" } })).toBe("The setting AWS_DEFAULT_REGION differs between the run and the console.");
  });
  it("11: secrets", () => {
    expect(blocker({ secretEnv: ["MYSTERY"] })).toBe("The run used a secret setting the console does not know (MYSTERY).");
    expect(blocker({ secretEnv: ["GOLFAPI_KEY"] }, { secretAvailable: (n) => n !== "GOLFAPI_KEY" })).toBe("The setting GOLFAPI_KEY is not available to the console.");
    expect(blocker({ secretEnv: ["PLAYBOOK_ID_SECRET", "GOLFAPI_KEY"] })).toBeNull();
  });
  it("S5: the hash is read last, only when every other check passed, and a big file is refused", () => {
    const sha = vi.fn(() => "abc");
    expect(blocker({}, { worklistSha256: sha, missing: ["/PB/db"] })).toContain("--db-dir");
    expect(blocker({ secretEnv: ["X"] }, { worklistSha256: sha })).toContain("secret");
    expect(sha).not.toHaveBeenCalled();
    expect(blocker({}, { worklistSha256: sha })).toBeNull();
    expect(sha).toHaveBeenCalledWith("/PB/wl.csv");
    expect(blocker({}, { worklistSha256: () => "too-large" })).toBe("The work list file is too large to check (--worklist).");
    expect(blocker({}, { worklistSha256: () => null })).toBe("The work list file is missing (--worklist).");
    expect(blocker({}, { worklistSha256: () => "zzz" })).toBe("The work list changed since this run started (--worklist).");
    expect(blocker({}, {}, { worklist: null })).toBe("The work list changed since this run started (--worklist).");
    expect(blocker({}, {}, { worklist: { path: "/PB/wl.csv", sha256: null } })).toBe("The work list changed since this run started (--worklist).");
  });
  it("reports the first failing check", () => {
    expect(blocker({ python: "/other", cwd: "/gone", secretEnv: ["X"] }, { missing: ["/gone"] })).toBe("The recorded Python path is not the one the console allows.");
    expect(blocker({ cwd: "/gone", secretEnv: ["X"] }, { missing: ["/gone", "/PB/db"] })).toBe("The recorded working folder is missing.");
    expect(blocker({ secretEnv: ["X"] }, { missing: ["/PB/db"] })).toBe("The course database folder is missing (--db-dir).");
  });
  it("never puts a value in a sentence", () => {
    expect(blocker({ python: "/secret/path/python" })).not.toContain("/secret");
  });
});

describe("buildResumeSpec", () => {
  it("is a caffeinate argument list made from the checked values, not the recorded ones", () => {
    const l = mkRun({}).launch!;
    const spec = buildResumeSpec(l, { python: "/allowed/python", script: "/real/batch_us.py", cwd: "/real/cwd" });
    expect(spec).toEqual({ command: "/usr/bin/caffeinate", args: ["-i", "/allowed/python", "-u", "/real/batch_us.py", ...l.argv], cwd: "/real/cwd" });
  });
});

describe("checkedPaths", () => {
  it("gives the allowed python and the real script and cwd", () => {
    const l = mkRun({}).launch!;
    expect(checkedPaths(l, facts({ real: { [SCRIPT]: "/R/s.py", "/PB/Train": "/R/cwd" } }))).toEqual({ python: "/venv/bin/python", script: "/R/s.py", cwd: "/R/cwd" });
    expect(checkedPaths(l, facts({ missing: ["/PB/Train"] }))).toBeNull();
  });
});

describe("childEnv", () => {
  const base = { HOME: "/h", PATH: "/web/bin", AWS_PROFILE: "mine", CD_UPLOAD: "1", CD_OTHER: "x", CLOUD_SOURCES_A: "a", GOLFAPI_DB_DIR: "/old", NODE_ENV: "development", NODE_OPTIONS: "--x", PORT: "3000", NEXT_PUBLIC_X: "1", __NEXT_PRIVATE: "1", BOOK_A: "1", LOCAL_FLOW: "1", TURBOPACK: "1", PLAYBOOK_ID_SECRET: "old-secret", GOLFAPI_KEY: "old-key", PLAYBOOK_PUSH_ROOT: "/p" };
  const launch = (env: Record<string, string>) => mkRun({ env }).launch!;
  it("keeps the console's own PATH and AWS settings, strips the rest, and forces CD_UPLOAD=none", () => {
    expect(childEnv(base, launch({ CD_UPLOAD: "none" }), {})).toEqual({ HOME: "/h", PATH: "/web/bin", AWS_PROFILE: "mine", CD_UPLOAD: "none" });
  });
  it("S2: a PATH or AWS value in launch.env never reaches the child", () => {
    const e = childEnv(base, launch({ CD_UPLOAD: "none", PATH: "/evil/bin", AWS_PROFILE: "evil", LD_PRELOAD: "/evil", PYTHONPATH: "/evil", GOLFAPI_MOCK: "1" }), {});
    expect(e).toEqual({ HOME: "/h", PATH: "/web/bin", AWS_PROFILE: "mine", CD_UPLOAD: "none" });
  });
  it("L3: drops secret-looking names from the console's env, except AWS_*; secrets from secretEnv come back", () => {
    const env = { HOME: "/h", MY_API_KEY: "k", github_token: "t", DB_PASSWORD: "p", SOME_Secret: "s", AWS_SECRET_ACCESS_KEY: "a", AWS_SESSION_TOKEN: "b", AWS_ACCESS_KEY_ID: "c", KEYBOARD: "x" };
    expect(childEnv(env, launch({ CD_UPLOAD: "none" }), {})).toEqual({ HOME: "/h", AWS_SECRET_ACCESS_KEY: "a", AWS_SESSION_TOKEN: "b", AWS_ACCESS_KEY_ID: "c", CD_UPLOAD: "none" });
    expect(childEnv(env, launch({ CD_UPLOAD: "none" }), { GOLFAPI_KEY: "g" }).GOLFAPI_KEY).toBe("g");
  });
  it("passes a four-digit NAIP year only", () => {
    expect(childEnv(base, launch({ CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "2022" }), {}).CLOUD_SOURCES_NAIP_YEAR).toBe("2022");
    expect(childEnv(base, launch({ CD_UPLOAD: "none", CLOUD_SOURCES_NAIP_YEAR: "x; rm" }), {}).CLOUD_SOURCES_NAIP_YEAR).toBeUndefined();
    expect(childEnv(base, launch({ CD_UPLOAD: "none" }), {}).CLOUD_SOURCES_NAIP_YEAR).toBeUndefined();
  });
  it("sets the given secrets, and a base secret is not passed on without one", () => {
    expect(childEnv(base, launch({}), { PLAYBOOK_ID_SECRET: "s1" })).toMatchObject({ PLAYBOOK_ID_SECRET: "s1" });
    expect(childEnv(base, launch({}), { PLAYBOOK_ID_SECRET: "s1" }).GOLFAPI_KEY).toBeUndefined();
    expect(childEnv(base, launch({}), {}).PLAYBOOK_ID_SECRET).toBeUndefined();
  });
  it("does not mutate its input", () => {
    const copy = { ...base };
    const l = launch({ CD_UPLOAD: "none" });
    childEnv(base, l, { GOLFAPI_KEY: "k" });
    expect(base).toEqual(copy);
    expect(l.env).toEqual({ CD_UPLOAD: "none" });
  });
});

describe("controlState", () => {
  const inp = (o: Partial<ControlStateInput>): ControlStateInput => ({
    hasRunFile: true, alive: false, controlVersion: 1, stopRequested: false, pauseRequested: false, endedReason: null, endedAt: null, blocker: null, unfinished: 3, earlierAlive: false, ...o,
  });
  const OLD = "This run was started by older driver code. Stop it in its terminal with Ctrl-C.";
  const NO_PAUSE = "This run was started by driver code that has no pause. Stop is available.";
  it("no run file: unknown, nothing offered", () => {
    expect(controlState(inp({ hasRunFile: false }))).toMatchObject({ phase: "unknown", canPause: false, pauseBlocked: null, canStop: false, canResume: false, resumable: false, stopBlocked: null, endedAt: null });
  });
  it("alive: running, can stop", () => {
    expect(controlState(inp({ alive: true, endedAt: "x" }))).toEqual({ phase: "running", canStop: true, stopBlocked: null, canPause: false, pauseBlocked: NO_PAUSE, resumable: true, canResume: false, resumeWait: null, resumeBlocked: null, startBlocked: "This run is already running.", addBlocked: null, unfinished: 3, endedAt: null });
  });
  it("alive with an older driver: cannot stop, says why", () => {
    expect(controlState(inp({ alive: true, controlVersion: 0 }))).toMatchObject({ phase: "running", canStop: false, stopBlocked: OLD });
  });
  it("alive with a waiting stop: stopping", () => {
    expect(controlState(inp({ alive: true, stopRequested: true }))).toMatchObject({ phase: "stopping", canStop: false, canResume: false });
  });
  it("alive with version 2: can pause, no pause sentence", () => {
    expect(controlState(inp({ alive: true, controlVersion: 2 }))).toMatchObject({ phase: "running", canPause: true, pauseBlocked: null, canStop: true });
  });
  it("alive with version 1: cannot pause and says why, only while no request waits", () => {
    expect(controlState(inp({ alive: true, controlVersion: 1 }))).toMatchObject({ canPause: false, pauseBlocked: NO_PAUSE, canStop: true });
    expect(controlState(inp({ alive: true, controlVersion: 1, stopRequested: true })).pauseBlocked).toBeNull();
    expect(controlState(inp({ alive: true, controlVersion: 0 })).canPause).toBe(false);
  });
  it("alive with a waiting pause: pausing, Stop still offered, Pause not", () => {
    expect(controlState(inp({ alive: true, controlVersion: 2, pauseRequested: true }))).toMatchObject({ phase: "pausing", canStop: true, canPause: false, pauseBlocked: null, canResume: false });
  });
  it("a leftover pause file next to a live driver without pause support is ignored", () => {
    for (const v of [0, 1]) expect(controlState(inp({ alive: true, controlVersion: v, pauseRequested: true })).phase).toBe("running");
    expect(controlState(inp({ alive: true, controlVersion: 1, pauseRequested: true }))).toMatchObject({ phase: "running", canPause: false, pauseBlocked: NO_PAUSE });
  });
  it("stop wins over pause", () => {
    expect(controlState(inp({ alive: true, controlVersion: 2, pauseRequested: true, stopRequested: true }))).toMatchObject({ phase: "stopping", canStop: false, canPause: false });
  });
  it("a leftover pause or stop request with a dead driver changes nothing", () => {
    const plain = controlState(inp({}));
    expect(controlState(inp({ pauseRequested: true, stopRequested: true }))).toEqual(plain);
    expect(plain).toMatchObject({ phase: "paused", canResume: true, canPause: false, pauseBlocked: null });
  });
  it("ended reason paused follows the ordinary rules", () => {
    expect(controlState(inp({ endedReason: "paused" }))).toMatchObject({ phase: "paused", canResume: true });
    expect(controlState(inp({ endedReason: "paused", blocker: "b" }))).toMatchObject({ phase: "stopped" });
    expect(controlState(inp({ endedReason: "paused", unfinished: 0 }))).toMatchObject({ phase: "finished" });
  });
  it("not alive, finished by record or by nothing left", () => {
    expect(controlState(inp({ endedReason: "finished", endedAt: "t" }))).toMatchObject({ phase: "finished", endedAt: "t", canResume: true });
    expect(controlState(inp({ unfinished: 0 }))).toMatchObject({ phase: "finished", canResume: false });
    expect(controlState(inp({ unfinished: 0, blocker: "b" }))).toMatchObject({ phase: "finished", canResume: false, resumable: false });
  });
  it("not alive with courses left: paused when resumable, stopped when not", () => {
    expect(controlState(inp({ endedReason: "stopped" }))).toMatchObject({ phase: "paused", canResume: true, resumable: true, resumeBlocked: null });
    expect(controlState(inp({ blocker: "Nope." }))).toMatchObject({ phase: "stopped", canResume: false, resumable: false, resumeBlocked: "Nope." });
  });
});

describe("controlState resumeWait", () => {
  const WAIT = "A course process from the earlier start still seems to be running (checked by process id). Resume becomes available when it ends.";
  const base = { hasRunFile: true, alive: false, controlVersion: 1, stopRequested: false, pauseRequested: false, endedReason: null, endedAt: null, blocker: null, unfinished: 3 };
  it("a dead driver with a live earlier process waits: phase and resumable stay, canResume is false", () => {
    expect(controlState({ ...base, earlierAlive: true })).toMatchObject({ phase: "paused", resumable: true, canResume: false, resumeWait: WAIT });
    expect(controlState({ ...base, earlierAlive: true, blocker: "No." })).toMatchObject({ phase: "stopped", resumable: false, resumeWait: WAIT });
  });
  it("no live earlier process: null and Resume offered", () => {
    expect(controlState({ ...base, earlierAlive: false })).toMatchObject({ canResume: true, resumeWait: null });
  });
  it("always null while the driver is alive, and for an unknown run", () => {
    expect(controlState({ ...base, alive: true, earlierAlive: true }).resumeWait).toBeNull();
    expect(controlState({ ...base, hasRunFile: false, earlierAlive: true }).resumeWait).toBeNull();
  });
});

describe("unfinishedCount", () => {
  it("adds pending, retry-on-resume rows and stalled cards", () => {
    const pending = [{ key: K1 }, { key: K2 }];
    const completed = [{ retryOnResume: true }, { retryOnResume: false }, { retryOnResume: true }];
    const current = [{ stalled: true }, { stalled: false }];
    expect(unfinishedCount({ pending, completed, current } as never)).toBe(2 + 2 + 1);
    expect(unfinishedCount({ pending: null, completed: [], current: [] })).toBe(0);
  });
});

describe("controlState startRootBlocked", () => {
  const inp = (o: Partial<ControlStateInput>): ControlStateInput => ({
    hasRunFile: true, alive: false, controlVersion: 1, stopRequested: false, pauseRequested: false, endedReason: null, endedAt: null, blocker: null, unfinished: 3, earlierAlive: false, ...o,
  });
  it.each([NO_PUSH_ROOT, NO_DRIVE_ROOT, DRIVE_NOT_ATTACHED, DRIVE_INVALID])("a root start blocker sets the flag: %s", (s) => {
    expect(controlState(inp({ startBlocker: s })).startRootBlocked).toBe(true);
  });
  it("another start blocker leaves the flag out", () => {
    expect(controlState(inp({ startBlocker: "The Python program is missing." }))).not.toHaveProperty("startRootBlocked");
  });
  it("a live driver shows the running sentence: no flag", () => {
    expect(controlState(inp({ alive: true, startBlocker: NO_DRIVE_ROOT }))).not.toHaveProperty("startRootBlocked");
  });
  it("no blocker: no flag", () => {
    expect(controlState(inp({ startBlocker: null }))).not.toHaveProperty("startRootBlocked");
  });
});
