import { describe, it, expect } from "vitest";
import { parseTiming, timingVendorId, stageCells, type StageCellsInput } from "../stages";
import { K1, LONG1, T0, T1, T2, timingJson } from "./helpers";

describe("parseTiming", () => {
  it("picks only the name, hole count, stage seconds/ranAt and skipped keys", () => {
    const t = parseTiming(timingJson(K1, { seed: T1 }, { skipped: { greens: { why: "x" } } }));
    expect(t).toEqual({ name: "Some Golf Links", holes: 18, stages: { seed: { seconds: 3.5, ranAt: T1 } }, skipped: ["greens"] });
    expect(JSON.stringify(t)).not.toContain("FAKE-");
  });
  it("is tolerant of junk", () => {
    const empty = { name: null, holes: null, stages: {}, skipped: [] };
    expect(parseTiming(null)).toEqual(empty);
    expect(parseTiming("x")).toEqual(empty);
    expect(parseTiming({ stages: { a: 5, b: { seconds: "x" } }, info: { seed: { tags: { name: 5 } } } })).toEqual({
      ...empty, stages: { b: { seconds: null, ranAt: null } },
    });
  });
});

describe("parseTiming holes and timingVendorId", () => {
  const withHoles = (holes: unknown) => parseTiming({ info: { seed: { holes } } }).holes;
  it("accepts holes only as an integer 1..99", () => {
    expect([withHoles(18), withHoles(99), withHoles(1)]).toEqual([18, 99, 1]);
    for (const bad of [0, 100, -3, 18.5, "18", null]) expect(withHoles(bad)).toBeNull();
  });
  it("picks the long vendor id separately", () => {
    expect(timingVendorId(timingJson(K1, {}))).toBe(LONG1);
    expect(timingVendorId(null)).toBeNull();
    expect(timingVendorId({ info: { seed: { golfapiLongId: 5 } } })).toBeNull();
  });
});

const base: StageCellsInput = {
  stageOrder: ["seed", "generate", "osmfill", "cutout", "eval"], optionalStages: ["cutout"], stagesArg: "seed,generate,osmfill,eval",
  defaultStages: ["seed", "generate"], courseRunFlags: [], timing: null, attemptStartedAt: T1,
};
const states = (i: StageCellsInput) => stageCells(i).map((c) => `${c.name}:${c.state}`);

describe("stageCells: run again", () => {
  const rerunBase = { ...base, stagesArg: "seed,generate,osmfill,eval", courseRunFlags: ["--cutout"] };
  it("steps before the rerun step are kept, from it on today's states", () => {
    const timing = parseTiming(timingJson(K1, { osmfill: T2 }));
    expect(states({ ...rerunBase, timing, rerunFrom: "osmfill" })).toEqual(["seed:kept", "generate:kept", "osmfill:done", "cutout:running", "eval:waiting"]);
  });
  it("with no timing yet the first step from the rerun step runs", () => {
    expect(states({ ...rerunBase, rerunFrom: "osmfill" })).toEqual(["seed:kept", "generate:kept", "osmfill:running", "cutout:waiting", "eval:waiting"]);
  });
  it("a step that was not asked for stays off, an unknown rerun step changes nothing", () => {
    expect(states({ ...base, rerunFrom: "eval" })).toEqual(["seed:kept", "generate:kept", "osmfill:kept", "cutout:off", "eval:running"]);
    expect(states({ ...base, rerunFrom: "bogus" })).toEqual(states(base));
    expect(states({ ...base, rerunFrom: null })).toEqual(states(base));
  });
});

describe("stageCells", () => {
  it("with no timing the first asked-for stage runs, optional off", () => {
    expect(states(base)).toEqual(["seed:running", "generate:waiting", "osmfill:waiting", "cutout:off", "eval:waiting"]);
  });
  it("done / running / waiting", () => {
    const timing = parseTiming(timingJson(K1, { seed: T2 }));
    expect(states({ ...base, timing })).toEqual(["seed:done", "generate:running", "osmfill:waiting", "cutout:off", "eval:waiting"]);
    expect(stageCells({ ...base, timing })[0].seconds).toBe(3.5);
  });
  it("an optional stage is asked for by its flag", () => {
    expect(states({ ...base, courseRunFlags: ["--cutout"] })).toContain("cutout:waiting");
  });
  it("stagesArg null uses defaultStages", () => {
    expect(states({ ...base, stagesArg: null })).toEqual(["seed:running", "generate:waiting", "osmfill:off", "cutout:off", "eval:off"]);
  });
  it("a stage from an earlier attempt is not done", () => {
    const timing = parseTiming(timingJson(K1, { seed: T0 }));
    expect(states({ ...base, timing })[0]).toBe("seed:running");
  });
  it("skipped stages are not running", () => {
    const timing = parseTiming(timingJson(K1, { seed: T2 }, { skipped: { generate: {} } }));
    expect(states({ ...base, timing })).toEqual(["seed:done", "generate:skipped", "osmfill:running", "cutout:off", "eval:waiting"]);
  });
  it("a done stage that was not asked for shows done", () => {
    const timing = parseTiming(timingJson(K1, { cutout: T2 }));
    expect(states({ ...base, timing })[3]).toBe("cutout:done");
  });
  it("all done leaves nothing running", () => {
    const timing = parseTiming(timingJson(K1, { seed: T2, generate: T2, osmfill: T2, eval: T2 }));
    expect(states({ ...base, timing }).filter((s) => s.endsWith(":running"))).toEqual([]);
  });
});
