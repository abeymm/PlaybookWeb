import { describe, it, expect } from "vitest";
import { buildRerunSpec, rerunInputBlocker, rerunStagesFor, RERUN_START_STAGES, resumeBlocker, startBlocker, BAD_RERUN_FROM, BAD_RERUN_KEYS, type ControlFacts } from "../control";
import { buildPlanSpec, parsePlanLine, toPlanResponse } from "../plan";
import { parseLedger } from "../ledger";
import { planSummary } from "../planText";
import { courseNotes } from "../courseRowText";
import { buildCourseRows } from "../courseRows";
import { buildBoard } from "../lanes";
import { courseLine, driverRefusalText, RERUN_GENERIC_REFUSAL, RERUN_INTRO, stepsLine } from "../rerunText";
import { buildCourseDetail } from "../coursedetail";
import { parseRunFile, type RunFile } from "../runfile";
import type { PlanResponse } from "../types";
import { K1, K2, K3, T1, T2, runFileJson, ledgerRow } from "./helpers";

const SCRIPT = "/PB/Train/segformer_green/golfapi_pipeline/golfapi/batch_us.py";
const STAGES = "seed,generate,osmfill,greens,cutout,qc";
const argv = (...tail: string[]): string[] => ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--db-dir", "/PB/db", "--stages", STAGES, ...tail];
const launchOf = (a: string[]) => ({ python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train", argv: a, env: { CD_UPLOAD: "none" } as Record<string, string>, secretEnv: [] as string[] });
const mkRun = (a: string[] = [...argv(), "--", "--read-stats"], over: Record<string, unknown> = {}): RunFile =>
  parseRunFile(runFileJson({
    control: { version: 1 }, launch: launchOf(a), worklist: { path: "/PB/wl.csv", sha256: "abc" },
    stageOrder: ["seed", "generate", "osmfill", "greens", "tees", "cutout", "qc"], optionalStages: ["cutout"], ...over,
  })) as RunFile;
const facts = (): ControlFacts => ({
  runDir: "/real/run", allowedPython: "/venv/bin/python", trainingRoots: ["/PB/Train"], playbookRoot: "/PB", serverEnv: {},
  exists: () => true, realpath: (p) => p, worklistSha256: () => "abc", secretAvailable: () => true,
});
const checked = { python: "/venv/bin/python", script: SCRIPT, cwd: "/PB/Train" };

describe("a recorded --only-keys or --rerun-from", () => {
  const SENTENCE = "The recorded start of this run is not a normal start. Start it once from the terminal.";
  it.each([
    ["--only-keys", [...argv(), "--only-keys", K1]], ["--only-keys=", [...argv(), `--only-keys=${K1}`]],
    ["--rerun-from", [...argv(), "--rerun-from", "qc"]], ["--rerun-from=", [...argv(), "--rerun-from=qc"]],
    ["in the tail", [...argv(), "--", "--read-stats", "--only-keys", K1]], ["first", ["--rerun-from", "qc", ...argv()]],
  ])("is refused by both blockers: %s", (_n, a) => {
    expect(resumeBlocker(mkRun(a), facts())).toBe(SENTENCE);
    expect(startBlocker(mkRun(a), facts())).toBe(SENTENCE);
  });
  it.each([["--only"], ["--rerun"], ["--pla"], ["--only-k"]])("an abbreviated flag %s is refused by both blockers", (f) => {
    expect(resumeBlocker(mkRun([...argv(), f, "x"]), facts())).not.toBeNull();
    expect(startBlocker(mkRun([...argv(), f, "x"]), facts())).not.toBeNull();
  });
  it("two -- separators are refused", () => {
    expect(startBlocker(mkRun([...argv(), "--", "--read-stats", "--", "--read-stats"]), facts())).not.toBeNull();
  });
  it("a clean launch passes", () => expect(startBlocker(mkRun(), facts())).toBeNull());
});

describe("rerunStagesFor", () => {
  it("is the recorded --stages kept to the allowed list, in the run's step order, never seed", () => {
    expect(rerunStagesFor(mkRun())).toEqual(["generate", "osmfill", "greens", "cutout", "qc"]);
  });
  it("accepts the --stages=a,b form", () => {
    expect(rerunStagesFor(mkRun(["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--stages=qc,generate"]))).toEqual(["generate", "qc"]);
  });
  it("without --stages it is the run file's defaults; --cutout adds cutout; no other flag adds a step", () => {
    const a = ["--out-root", "/real/run", "--worklist", "/PB/wl.csv"];
    expect(rerunStagesFor(mkRun(a, { defaultStages: ["seed", "generate", "greens"] }))).toEqual(["generate", "greens"]);
    expect(rerunStagesFor(mkRun([...a, "--cutout"], { defaultStages: ["generate"] }))).toEqual(["generate", "cutout"]);
    expect(rerunStagesFor(mkRun(a, { defaultStages: ["generate"], courseRunFlags: ["--cutout"] }))).toEqual(["generate"]);
  });
  it("the owner's shape: the long --stages list plus --cutout", () => {
    const order = ["seed", "generate", "osmfill", "greens", "tees", "elevation", "sidecar", "trees", "cutout", "eval", "compat", "qc", "reviewpack"];
    const a = ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--stages", "seed,generate,osmfill,greens,tees,elevation,sidecar,trees,eval,compat,qc,reviewpack", "--cutout"];
    expect(rerunStagesFor(mkRun(a, { stageOrder: order }))).toEqual(order.slice(1).filter((x) => x !== "trees"));
  });
  it("never offers trees, even when the run has it", () => {
    const a = ["--out-root", "/real/run", "--worklist", "/PB/wl.csv", "--stages", "seed,generate,sidecar,trees,eval"];
    expect(rerunStagesFor(mkRun(a, { stageOrder: ["seed", "generate", "sidecar", "trees", "eval"] }))).toEqual(["generate", "sidecar", "eval"]);
    expect(rerunInputBlocker(mkRun(a, { stageOrder: ["seed", "generate", "sidecar", "trees", "eval"] }), [K1], "trees")).toBe(BAD_RERUN_FROM);
  });
  it("is empty for a launch that does not parse or a run without a launch", () => {
    expect(rerunStagesFor(mkRun(["--nope"]))).toEqual([]);
    expect(rerunStagesFor(parseRunFile(runFileJson({})) as RunFile)).toEqual([]);
  });
  it("the allowed list never holds seed or prefetch", () => {
    expect(RERUN_START_STAGES).not.toContain("seed");
    expect(RERUN_START_STAGES).not.toContain("prefetch");
    expect(RERUN_START_STAGES).not.toContain("trees");
    expect(RERUN_START_STAGES).toHaveLength(11);
  });
});

describe("rerunInputBlocker", () => {
  const run = mkRun();
  const ten = Array.from({ length: 10 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  it("accepts 1 to 10 different valid keys and a listed step", () => {
    expect(rerunInputBlocker(run, [K1], "greens")).toBeNull();
    expect(rerunInputBlocker(run, ten, "qc")).toBeNull();
  });
  it.each([
    ["no keys", []], ["11 keys", [...ten, K1]], ["a repeated key", [K1, K1]], ["a bad shape", ["../x"]], ["a non-string", [5]], ["not a list", K1], ["empty text", [""]],
  ])("refuses %s", (_n, keys) => expect(rerunInputBlocker(run, keys, "qc")).toBe(BAD_RERUN_KEYS));
  it.each([["seed"], ["prefetch"], ["tees"], ["nope"], [5], [undefined], ["qc,generate"], ["--plan"]])("refuses the step %s", (from) =>
    expect(rerunInputBlocker(run, [K1], from)).toBe(BAD_RERUN_FROM));
});

describe("buildRerunSpec", () => {
  const launch = (a: string[]) => mkRun(a).launch as NonNullable<RunFile["launch"]>;
  const count = (args: string[], f: string): number => args.filter((x) => x === f).length;
  it("puts both flags before the -- separator; the recorded argv is otherwise identical", () => {
    const l = launch([...argv(), "--", "--read-stats"]);
    const s = buildRerunSpec(l, checked, [K1, K2], "greens", false);
    expect(s.command).toBe("/usr/bin/caffeinate");
    expect(s.args).toEqual(["-i", "/venv/bin/python", "-u", SCRIPT, ...argv(), "--only-keys", `${K1},${K2}`, "--rerun-from", "greens", "--", "--read-stats"]);
    expect(s.args.indexOf("--only-keys")).toBeLessThan(s.args.indexOf("--"));
    expect(s.args.indexOf("--rerun-from")).toBeLessThan(s.args.indexOf("--"));
    expect(s.cwd).toBe("/PB/Train");
  });
  it("appends the flags when the argv has no --", () => {
    const s = buildRerunSpec(launch(argv()), checked, [K1], "qc", false);
    expect(s.args.slice(-4)).toEqual(["--only-keys", K1, "--rerun-from", "qc"]);
    expect(s.args).not.toContain("--");
  });
  it("the preview runs the checked python directly with --plan before the --", () => {
    const l = launch([...argv(), "--", "--read-stats"]);
    const s = buildRerunSpec(l, checked, [K1], "qc", true);
    expect(s.command).toBe("/venv/bin/python");
    expect(s.args.slice(0, 3)).toEqual(["-B", "-u", SCRIPT]);
    expect(s.args.slice(-7)).toEqual(["--plan", "--only-keys", K1, "--rerun-from", "qc", "--", "--read-stats"]);
    expect(JSON.stringify(s)).not.toContain("caffeinate");
  });
  it("never duplicates a flag, and stays equal to the plain plan command plus the two flags", () => {
    const l = launch([...argv(), "--", "--read-stats"]);
    for (const plan of [true, false]) {
      const a = buildRerunSpec(l, checked, [K1], "qc", plan).args;
      for (const f of ["--only-keys", "--rerun-from", "--"]) expect(count(a, f)).toBe(1);
      expect(count(a, "--plan")).toBe(plan ? 1 : 0);
    }
    const plain = buildPlanSpec(l, checked).args;
    const rerun = buildRerunSpec(l, checked, [K1], "qc", true).args;
    const without = rerun.filter((x, i) => !(["--only-keys", "--rerun-from"].includes(x) || (i > 0 && ["--only-keys", "--rerun-from"].includes(rerun[i - 1]))));
    expect(without).toEqual(plain);
  });
  it("a key is only joined into one value; nothing else from the request enters", () => {
    const s = buildRerunSpec(launch(argv()), checked, [K1, K2, K3], "qc", false);
    expect(s.args.filter((a) => a.includes(K1))).toEqual([`${K1},${K2},${K3}`]);
  });
});

describe("plan line: rerun fields", () => {
  const SHA = "a".repeat(64);
  const base = (): Record<string, unknown> => ({
    plan: 1, worklistSha256: SHA, rows: 5, inScope: 4, done: 1, skipped: 0, beyondLimit: 0,
    toRun: [{ key: K1, club: "C", course: "L", city: "Reno", state: "NV", rerunFrom: "greens" }],
    rerun: { from: "greens", stages: ["greens", "cutout", "qc"] }, pendingRerun: 2,
  });
  const line = (o: unknown): string => JSON.stringify(o) + "\n";
  it("parses rerun, pendingRerun and the entry's rerunFrom", () => {
    expect(parsePlanLine(line(base()))).toMatchObject({ pendingRerun: 2, rerun: { from: "greens", stages: ["greens", "cutout", "qc"] }, toRun: [{ rerunFrom: "greens" }] });
  });
  it("a plain plan line gets none of the new keys", () => {
    const o = { ...base() };
    delete o.rerun;
    delete o.pendingRerun;
    o.toRun = [{ key: K1, club: null, course: null, city: null, state: null }];
    const p = parsePlanLine(line(o)) as object;
    expect(Object.keys(p)).not.toContain("rerun");
    expect(Object.keys(p)).not.toContain("pendingRerun");
    expect(Object.keys((p as { toRun: object[] }).toRun[0])).not.toContain("rerunFrom");
  });
  it("drops unknown step names; a rerun with an unknown from is dropped whole", () => {
    const o = { ...base(), rerun: { from: "greens", stages: ["greens", "bogus", "qc", "qc", 5] } };
    expect(parsePlanLine(line(o))?.rerun).toEqual({ from: "greens", stages: ["greens", "qc"] });
    expect(parsePlanLine(line({ ...base(), rerun: { from: "bogus", stages: ["qc"] } }))?.rerun).toBeUndefined();
    expect(parsePlanLine(line({ ...base(), rerun: "qc" }))?.rerun).toBeUndefined();
  });
  it("hostile text in these fields never reaches the response", () => {
    const evil = `FAKE-VENDOR-1${"x".repeat(10_000)}‮`;
    const o = {
      ...base(), pendingRerun: evil, rerun: { from: "greens", stages: [evil, "qc", "FAKE-VENDOR-1"] },
      toRun: [{ key: K1, club: "C", course: "L", city: "Reno", state: "NV", rerunFrom: evil }],
    };
    const p = parsePlanLine(line(o));
    expect(p).not.toBeNull();
    const r = toPlanResponse("grp/a", T1, p!, [], new Set());
    const text = JSON.stringify(r);
    expect(text).not.toContain("FAKE-VENDOR-1");
    expect(text).not.toContain("‮");
    expect(text.length).toBeLessThan(2000);
    expect(r.rerun).toEqual({ from: "greens", stages: ["qc"] });
    expect(r.shown[0].rerunFrom).toBeNull();
    expect(r.pendingRerun).toBeUndefined();
  });
  it("toPlanResponse carries pendingRerun, rerun and the entry's rerunFrom", () => {
    const r = toPlanResponse("grp/a", T1, parsePlanLine(line(base()))!, [], new Set());
    expect(r).toMatchObject({ pendingRerun: 2, rerun: { from: "greens", stages: ["greens", "cutout", "qc"] }, shown: [{ rerunFrom: "greens" }] });
  });
});

describe("the board: ledger rerunFrom to row to note", () => {
  it("the ledger keeps a safe token and drops the rest", () => {
    const text = [ledgerRow(K1, { forced: true, rerunFrom: "greens" }), ledgerRow(K2, { rerunFrom: "x".repeat(200) }), ledgerRow(K3, { rerunFrom: 7 })].map((r) => JSON.stringify(r)).join("\n");
    const rows = parseLedger(text).rows;
    expect(rows[0].rerunFrom).toBe("greens");
    expect(Object.keys(rows[1])).not.toContain("rerunFrom");
    expect(Object.keys(rows[2])).not.toContain("rerunFrom");
  });
  it("the newest row's value reaches the course row and its note", () => {
    const rows = parseLedger([ledgerRow(K1, { attempt: 1 }), ledgerRow(K1, { attempt: 2, started: T2, rerunFrom: "qc" })].map((r) => JSON.stringify(r)).join("\n")).rows;
    const run = parseRunFile(runFileJson({ toRun: [K1] })) as RunFile;
    const facts = () => ({ name: null, state: null, stages: [], holes: { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null } });
    const b = buildBoard({ run, rows, markers: [], driverAlive: false, now: Date.parse(T2), facts });
    const [row] = buildCourseRows(b, new Map(), () => null);
    expect(row.rerunFrom).toBe("qc");
    expect(courseNotes(row, true)).toContain("run again from qc");
  });
  it("a row without it has null and no such note", () => {
    const rows = parseLedger(JSON.stringify(ledgerRow(K1))).rows;
    const run = parseRunFile(runFileJson({ toRun: [K1] })) as RunFile;
    const facts = () => ({ name: null, state: null, stages: [], holes: { expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null } });
    const [row] = buildCourseRows(buildBoard({ run, rows, markers: [], driverAlive: false, now: Date.parse(T2), facts }), new Map(), () => null);
    expect(row.rerunFrom).toBeNull();
    expect(courseNotes(row, true).join(" ")).not.toContain("run again");
  });
});

describe("plan dialog text", () => {
  const plan = (over: Partial<PlanResponse> = {}): PlanResponse => ({
    run: "r", sha: "a".repeat(64), startedAt: T1, rows: 10, inScope: 10, done: 4, skipped: 0, beyondLimit: 0, toRun: 6, shown: [], counts: { fresh: 3, failedBefore: 2, cutOff: 1 }, ...over,
  });
  it("shows Run again pending only when more than zero", () => {
    expect(planSummary(plan({ pendingRerun: 2 }))).toContain("Run again pending: 2");
    expect(planSummary(plan({ pendingRerun: 0 })).join(" ")).not.toContain("Run again");
    expect(planSummary(plan()).join(" ")).not.toContain("Run again");
  });
  it("the steps line", () => {
    expect(stepsLine({ rerun: { from: "greens", stages: ["greens", "qc"] } })).toBe("Steps that will run: greens, qc");
    expect(stepsLine({})).toBeNull();
    expect(stepsLine({ rerun: { from: "qc", stages: [] } })).toBeNull();
  });
  it("the course line and the fixed intro", () => {
    const shown = (name: string | null) => ({ shown: [{ key: K1, name, place: null, last: "new" as const }] });
    expect(courseLine(shown("Club · Links"), "Page name")).toBe("Club · Links");
    expect(courseLine(shown(null), "Page name")).toBe("Page name");
    expect(courseLine(shown(null), null)).toBe("Name not known");
    expect(courseLine({ shown: [] }, null)).toBe("Name not known");
    expect(RERUN_INTRO).toBe("This step and every later step run again. Earlier steps keep their results. No model work is done: saved model results are reused. The last finished result is kept as a safety copy.");
  });
});

describe("driverRefusalText", () => {
  it("maps a known reason to a fixed text and never passes the raw line", () => {
    const t = driverRefusalText("noise FAKE-VENDOR-1\nbatch_us refused: a course has not finished; start the list instead\n");
    expect(t).toBe("This course has not finished yet. Use Run the list… instead.");
    expect(t).not.toContain("FAKE-VENDOR-1");
    expect(driverRefusalText("batch_us refused: zzz", false)).toBeNull();
  });
  it("an unknown reason gives the generic text", () => {
    expect(driverRefusalText("batch_us refused: something new /Users/x/secret")).toBe(RERUN_GENERIC_REFUSAL);
    expect(RERUN_GENERIC_REFUSAL).toBe("The driver refused this. Nothing was started.");
  });
  it("no refusal line gives null", () => {
    expect(driverRefusalText("Traceback ...\nerror: boom")).toBeNull();
    expect(driverRefusalText("")).toBeNull();
  });
});

describe("course detail: rerun", () => {
  const detail = (rows: ReturnType<typeof ledgerRow>[], over: Record<string, unknown> = {}) => {
    const parsed = parseLedger(rows.map((r) => JSON.stringify(r)).join("\n")).rows;
    return buildCourseDetail({
      runId: "r", live: false, run: parseRunFile(runFileJson({ toRun: [K1] })) as RunFile, key: K1, name: null, state: null, marker: null, driverAlive: false, resumable: true,
      rows: parsed, timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: Date.parse(T2), redact: () => null,
      rerunStages: ["generate", "qc"], ...over,
    });
  };
  it("is offered for a finished or failed newest result when the run allows a start", () => {
    expect(detail([ledgerRow(K1)]).rerun).toEqual({ stages: ["generate", "qc"] });
    expect(detail([ledgerRow(K1, { status: "failed", failureClass: "no-holes" })]).rerun).toEqual({ stages: ["generate", "qc"] });
  });
  it("is not offered when cut off, skipped, unknown, or when the run does not allow a start", () => {
    expect(detail([ledgerRow(K1, { status: "failed", failureClass: "interrupted" })]).rerun).toBeNull();
    expect(detail([ledgerRow(K1, { status: "weird" })]).rerun).toBeNull();
    expect(detail([ledgerRow(K1)], { rerunStages: null }).rerun).toBeNull();
    expect(detail([ledgerRow(K1)], { rerunStages: [] }).rerun).toBeNull();
    expect(detail([ledgerRow(K1)], { rerunStages: undefined }).rerun).toBeNull();
  });
});
