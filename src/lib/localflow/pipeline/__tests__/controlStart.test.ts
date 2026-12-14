import { describe, it, expect } from "vitest";
import { resumeBlocker, startBlocker, WORKLIST_TOO_LARGE, type ControlFacts } from "../control";
import { buildPlanSpec, parsePlanLine } from "../plan";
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

type FactsOver = Partial<ControlFacts> & { missing?: string[] };
function facts(over: FactsOver = {}): ControlFacts {
  const missing = new Set(over.missing ?? []);
  return {
    runDir: "/real/run", allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: {},
    exists: (p) => !missing.has(p), realpath: (p) => (missing.has(p) ? null : p),
    worklistSha256: () => "abc", secretAvailable: () => true, ...over,
  };
}
const argvWith = (...extra: string[]): string[] => [...LAUNCH.argv.slice(0, 8), ...extra, ...LAUNCH.argv.slice(8)];

describe("startBlocker", () => {
  it("a changed work list: Resume refuses, Start allows", () => {
    const f = facts({ worklistSha256: () => "changed" });
    expect(resumeBlocker(mkRun(), f)).toBe("The work list changed since this run started (--worklist).");
    expect(startBlocker(mkRun(), f)).toBeNull();
  });
  it("with a confirmed hash it must equal the file now", () => {
    const f = facts({ worklistSha256: () => "changed" });
    expect(startBlocker(mkRun(), f, "changed")).toBeNull();
    expect(startBlocker(mkRun(), f, "abc")).toBe("The work list changed after the preview. Open the preview again.");
  });
  it("a clean run gives null", () => expect(startBlocker(mkRun(), facts())).toBeNull());

  const cases: [string, Record<string, unknown> | null, FactsOver, Record<string, unknown>][] = [
    ["no launch", null, {}, {}],
    ["old driver", {}, {}, { control: { version: 0 } }],
    ["redacted value", { argv: argvWith("--id-secret", "<redacted>") }, {}, {}],
    ["relative script", { script: "batch_us.py" }, {}, {}],
    ["push flag", { argv: argvWith("--push-root=/x") }, {}, {}],
    ["reprocess flag", { argv: argvWith("--reprocess") }, {}, {}],
    ["unknown flag", { argv: argvWith("--nope") }, {}, {}],
    ["bad value", { argv: argvWith("--workers", "99") }, {}, {}],
    ["wrong python", { python: "/other/python" }, {}, {}],
    ["wrong script", { script: "/PB/Train/other.py" }, {}, {}],
    ["cwd missing", {}, { missing: ["/PB/Train"] }, {}],
    ["out-root elsewhere", {}, { runDir: "/elsewhere" }, {}],
    ["work list missing", {}, { missing: ["/PB/wl.csv"] }, {}],
    ["work list outside the folder", {}, { playbookRoot: "/OTHER" }, {}],
    ["uploads not off", { env: { CD_UPLOAD: "s3" } }, {}, {}],
    ["secret unavailable", { secretEnv: ["GOLFAPI_KEY"] }, { secretAvailable: () => false }, {}],
    ["work list too large", {}, { worklistSha256: () => WORKLIST_TOO_LARGE }, {}],
    ["work list unreadable", {}, { worklistSha256: () => null }, {}],
  ];
  it.each(cases)("%s: both refuse with the same sentence", (_n, launch, f, runOver) => {
    const a = resumeBlocker(mkRun(launch, runOver), facts(f));
    expect(a).not.toBeNull();
    expect(startBlocker(mkRun(launch, runOver), facts(f))).toBe(a);
  });
  it("the hash is read last, only after every other check passed", () => {
    let reads = 0;
    const f = facts({ worklistSha256: () => (reads++, "abc") });
    expect(startBlocker(mkRun({ python: "/other/python" }), f)).not.toBeNull();
    expect(reads).toBe(0);
  });
});

describe("a recorded --plan", () => {
  const SENTENCE = "The recorded start of this run is not a normal start. Start it once from the terminal.";
  it.each([
    ["in the driver part", [...LAUNCH.argv.slice(0, 8), "--plan", ...LAUNCH.argv.slice(8)]],
    ["in the tail", [...LAUNCH.argv, "--plan"]],
    ["with a value", [...LAUNCH.argv.slice(0, 8), "--plan=1", ...LAUNCH.argv.slice(8)]],
  ])("is refused by both blockers %s", (_n, argv) => {
    expect(resumeBlocker(mkRun({ argv }), facts())).toBe(SENTENCE);
    expect(startBlocker(mkRun({ argv }), facts())).toBe(SENTENCE);
  });
});

describe("buildPlanSpec", () => {
  const checked = { python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train" };
  const launch = (argv: string[]) => mkRun({ argv }).launch as NonNullable<RunFile["launch"]>;
  it("runs the checked python directly, no caffeinate, with --plan last when there is no tail", () => {
    const spec = buildPlanSpec(launch(["--out-root", "/real/run", "--worklist", "/PB/wl.csv"]), checked);
    expect(spec.command).toBe("/venv/bin/python");
    expect(spec.args).toEqual(["-B", "-u", SCRIPT, "--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--plan"]);
    expect(spec.cwd).toBe("/PB/Train");
    expect(JSON.stringify(spec)).not.toContain("caffeinate");
  });
  it("puts --plan before the -- separator so it stays a driver flag; the tail is unchanged", () => {
    const spec = buildPlanSpec(launch(LAUNCH.argv), checked);
    expect(spec.args.slice(-3)).toEqual(["--plan", "--", "--read-stats"]);
    expect(spec.args.indexOf("--plan")).toBeLessThan(spec.args.indexOf("--"));
    expect(spec.args.filter((a) => a === "--plan")).toHaveLength(1);
    expect(spec.args.slice(spec.args.indexOf("--"))).toEqual(LAUNCH.argv.slice(LAUNCH.argv.indexOf("--")));
  });
});

describe("parsePlanLine", () => {
  const SHA = "a".repeat(64);
  const base = (): Record<string, unknown> => ({ plan: 1, worklistSha256: SHA, rows: 5, inScope: 4, done: 1, skipped: 1, beyondLimit: 0, toRun: [{ key: K1, club: "Club", course: "Links", city: "Reno", state: "NV" }] });
  const line = (o: unknown): string => JSON.stringify(o) + "\n";
  it("accepts the contract example", () => {
    const p = parsePlanLine(line(base()));
    expect(p).toEqual({ sha: SHA, rows: 5, inScope: 4, done: 1, skipped: 1, beyondLimit: 0, heldForReview: 0, toRun: [{ key: K1, club: "Club", course: "Links", city: "Reno", state: "NV" }] });
  });
  it("accepts null name fields", () => {
    const o = base();
    o.toRun = [{ key: K1, club: null, course: null, city: null, state: null }];
    expect(parsePlanLine(line(o))?.toRun[0]).toEqual({ key: K1, club: null, course: null, city: null, state: null });
  });
  it("rejects every wrong shape", () => {
    const bad: unknown[] = [
      line(base()) + line(base()), "{not json}\n", "", "\n\n", "[]\n", "null\n", "5\n",
      line({ ...base(), plan: 2 }), line({ ...base(), plan: "1" }),
      line({ ...base(), worklistSha256: "abc" }), line({ ...base(), worklistSha256: "A".repeat(64) }), line({ ...base(), worklistSha256: SHA + "0" }),
      line({ ...base(), rows: -1 }), line({ ...base(), inScope: 1.5 }), line({ ...base(), done: "1" }), line({ ...base(), skipped: 2 ** 60 }), line({ ...base(), beyondLimit: null }),
      line({ ...base(), toRun: {} }), line({ ...base(), toRun: "x" }), line({ ...base(), toRun: [5] }), line({ ...base(), toRun: [null] }),
      line({ ...base(), toRun: [{ key: "../x", club: null, course: null, city: null, state: null }] }),
      line({ ...base(), toRun: [{ key: 7, club: null, course: null, city: null, state: null }] }),
      line({ ...base(), toRun: [{ key: K1, club: 5, course: null, city: null, state: null }] }),
      line({ ...base(), toRun: [{ key: K1, club: null, course: {}, city: null, state: null }] }),
      line({ ...base(), toRun: [{ key: K1, club: null, course: null, city: null }] }),
    ];
    for (const b of bad) expect(parsePlanLine(b as string)).toBeNull();
  });
  it("accepts 50,000 entries and rejects 50,001", () => {
    const entry = { key: K1, club: null, course: null, city: null, state: null };
    expect(parsePlanLine(line({ ...base(), toRun: Array.from({ length: 50_000 }, () => entry) }))?.toRun).toHaveLength(50_000);
    expect(parsePlanLine(line({ ...base(), toRun: Array.from({ length: 50_001 }, () => entry) }))).toBeNull();
  });
  it("removes control characters and cuts names to 120 characters", () => {
    const o = base();
    o.toRun = [{ key: K2, club: "A\u0000B\u001b[31mC\nD\u007fE\u0085F", course: "x".repeat(300), city: "\u0007", state: "NV" }];
    const e = parsePlanLine(line(o))?.toRun[0];
    expect(e?.club).toBe("AB[31mCDEF");
    expect(e?.course).toHaveLength(120);
    expect(e?.city).toBeNull();
  });
  it("removes bidirectional controls and zero-width characters before the cut", () => {
    const o = base();
    o.toRun = [{ key: K1, club: "A\u200BB\u202EC\u2066D\uFEFFE\u2060F\u200F", course: "\u200B".repeat(5) + "x".repeat(130), city: "\u202A", state: null }];
    const e = parsePlanLine(line(o))?.toRun[0];
    expect(e?.club).toBe("ABCDEF");
    expect(e?.course).toBe("x".repeat(120));
    expect(e?.city).toBeNull();
  });
  it("tolerates a missing final newline and surrounding blank lines", () => {
    expect(parsePlanLine("\n" + JSON.stringify(base()))).not.toBeNull();
  });
});
