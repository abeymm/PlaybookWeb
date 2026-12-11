import { describe, it, expect } from "vitest";
import {
  buildAddSpec, buildSearchSpec, parseAddLine, parseSearchLine, refusalSentence, toAddResponse, toSearchResponse, toolPathOf, validateKeys, validateSearch,
  CHANGED_SENTENCE, GENERIC_REFUSAL, ID_SECRET_SENTENCE, NO_TOOL, NOT_CSV, OWN_COLUMNS,
} from "../worklistTool";
import type { CheckedPaths } from "../control";
import { K1, K2, K3 } from "./helpers";

const checked: CheckedPaths = { python: "/py/python", script: "/code/golfapi/batch_us.py", cwd: "/code" };
const paths = { worklist: "/data/list.csv", dbDir: "/data/db", toolIsFile: true };
const SHA = "a".repeat(64);
const line = (o: unknown): string => JSON.stringify(o) + "\n";
const course = (key: string, over: Record<string, unknown> = {}) => ({ key, club: "Club A", course: "Links", city: "Reno", state: "NV", holes: 18, inList: false, ...over });
const added = (key: string, over: Record<string, unknown> = {}) => ({ key, club: "Club A", course: "Links", city: "Reno", state: "NV", class: "RUN", flags: [], ...over });

describe("validateSearch", () => {
  const bad = (query: string, state?: string) => expect(validateSearch({ query, state })).toEqual(expect.any(String));
  it("accepts a normal query, with and without a state", () => {
    expect(validateSearch({ query: "Pebble Beach" })).toBeNull();
    expect(validateSearch({ query: "ab", state: "CA" })).toBeNull();
    expect(validateSearch({ query: "x".repeat(80) })).toBeNull();
  });
  it("length is counted after trim: 2 to 80", () => {
    bad("a");
    bad("   a   ");
    bad("x".repeat(81));
    expect(validateSearch({ query: "  ab  " })).toBeNull();
  });
  it("control and bidi characters are refused", () => {
    for (const c of ["\n", "\t", "\u0000", "\u007f", "‮", "​", "⁦"]) bad(`ab${c}cd`);
  });
  it("a query that starts with - is refused", () => {
    bad("--db-dir x");
    bad("-abc");
    bad("  --db-dir x");
  });
  it("state must be two capital letters", () => {
    for (const s of ["", "c", "ca", "CAL", "C1", "C ", " CA"]) bad("abc", s);
  });
});

describe("validateKeys", () => {
  it("accepts 1 to 10 distinct valid keys", () => {
    expect(validateKeys([K1])).toBeNull();
    expect(validateKeys([K1, K2, K3])).toBeNull();
  });
  it("refuses none, more than 10, duplicates, bad keys", () => {
    const many = Array.from({ length: 11 }, (_, i) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`);
    for (const k of [[], many, [K1, K1], ["nope"], [K1, "../x"], [K1, "--key"]]) expect(validateKeys(k)).toEqual(expect.any(String));
    expect(validateKeys(many.slice(0, 10))).toBeNull();
  });
});

describe("spec builders", () => {
  it("tool path is worklist_tool.py beside the checked script", () => {
    expect(toolPathOf(checked)).toBe("/code/golfapi/worklist_tool.py");
  });
  it("search: array shape, query as ONE element, --limit 50", () => {
    expect(buildSearchSpec(checked, paths, { query: "  Pebble Beach  ", state: "CA" })).toEqual({
      command: "/py/python", cwd: "/code",
      args: ["-B", "-u", "/code/golfapi/worklist_tool.py", "search", "--db-dir", "/data/db", "--worklist", "/data/list.csv", "--query", "Pebble Beach", "--state", "CA", "--limit", "50"],
    });
  });
  it("search without a state has no --state", () => {
    const s = buildSearchSpec(checked, paths, { query: "ab" });
    expect(typeof s).toBe("object");
    expect((s as { args: string[] }).args).not.toContain("--state");
  });
  it("add: --only-runnable and one --key per key", () => {
    expect(buildAddSpec(checked, paths, [K1, K2])).toEqual({
      command: "/py/python", cwd: "/code",
      args: ["-B", "-u", "/code/golfapi/worklist_tool.py", "add", "--db-dir", "/data/db", "--worklist", "/data/list.csv", "--only-runnable", "--key", K1, "--key", K2],
    });
  });
  it("a query that looks like a flag is refused, never put in the arguments", () => {
    expect(buildSearchSpec(checked, paths, { query: "--db-dir x" })).toEqual(expect.any(String));
    expect(buildSearchSpec(checked, paths, { query: "ab", state: "--" })).toEqual(expect.any(String));
  });
  it("bad keys are refused by the add builder", () => {
    expect(buildAddSpec(checked, paths, ["--worklist"])).toEqual(expect.any(String));
  });
  it("own column names and a non-csv work list are refused by the add builder", () => {
    expect(buildAddSpec(checked, { ...paths, ownColumns: true }, [K1])).toBe(OWN_COLUMNS);
    expect(buildAddSpec(checked, { ...paths, worklist: "/data/list.tsv" }, [K1])).toBe(NOT_CSV);
    expect(buildAddSpec(checked, { ...paths, worklist: "/data/LIST.CSV" }, [K1])).toEqual(expect.any(Object));
    expect(buildSearchSpec(checked, { ...paths, ownColumns: true }, { query: "ab" })).toEqual(expect.any(Object));
  });
  it("a missing tool file gives the fixed sentence", () => {
    expect(buildSearchSpec(checked, { ...paths, toolIsFile: false }, { query: "ab" })).toBe(NO_TOOL);
    expect(buildAddSpec(checked, { ...paths, toolIsFile: false }, [K1])).toBe(NO_TOOL);
    expect(NO_TOOL).toBe("The pipeline code on this Mac does not have the work list tool yet.");
  });
});

describe("parseSearchLine", () => {
  const ok = { search: 1, total: 2, courses: [course(K1), course(K2, { club: null, holes: null, inList: true })] };
  it("accepts the contract example", () => {
    expect(parseSearchLine(line(ok))).toEqual({
      total: 2,
      courses: [
        { key: K1, club: "Club A", course: "Links", city: "Reno", state: "NV", holes: 18, inList: false },
        { key: K2, club: null, course: "Links", city: "Reno", state: "NV", holes: null, inList: true },
      ],
    });
  });
  it("accepts no courses", () => {
    expect(parseSearchLine(line({ search: 1, total: 0, courses: [] }))).toEqual({ total: 0, courses: [] });
  });
  it("refuses everything else", () => {
    const cases: string[] = [
      "", "\n", "not json", line(ok) + line(ok), line(ok) + "junk\n", "[]", "null", line({ ...ok, search: 2 }), line({ ...ok, search: "1" }), line({ total: 1, courses: [] }),
      line({ ...ok, total: -1 }), line({ ...ok, total: 1.5 }), line({ ...ok, total: "2" }), line({ ...ok, courses: "x" }),
      line({ ...ok, courses: [course("bad-key")] }), line({ ...ok, courses: [course(K1, { inList: "no" })] }), line({ ...ok, courses: [course(K1, { holes: "18" })] }),
      line({ ...ok, courses: [course(K1, { holes: 1.5 })] }), line({ ...ok, courses: [course(K1, { holes: -1 })] }), line({ ...ok, courses: [course(K1, { club: 5 })] }),
      line({ ...ok, courses: [{ ...course(K1), key: undefined }] }),
      line({ ...ok, total: 99, courses: Array.from({ length: 51 }, () => course(K1)) }),
    ];
    for (const c of cases) expect(parseSearchLine(c)).toBeNull();
  });
  it("50 courses are accepted", () => {
    expect(parseSearchLine(line({ search: 1, total: 80, courses: Array.from({ length: 50 }, () => course(K1)) }))?.courses).toHaveLength(50);
  });
  it("names lose control and bidi characters and are cut to 120", () => {
    const r = parseSearchLine(line({ search: 1, total: 1, courses: [course(K1, { club: "A‮B\u0007C​D", course: "x".repeat(300), city: "\u0001‮" })] }));
    expect(r?.courses[0].club).toBe("ABCD");
    expect(r?.courses[0].course).toHaveLength(120);
    expect(r?.courses[0].city).toBeNull();
  });
  it("the response has name and place like the plan, and no more fields", () => {
    const line1 = parseSearchLine(line({ search: 1, total: 3, courses: [course(K1), course(K2, { club: null, course: null, city: null, state: "NV" })] }));
    expect(toSearchResponse("grp/a", line1!)).toEqual({
      run: "grp/a", total: 3,
      courses: [
        { key: K1, name: "Club A · Links", place: "Reno, NV", holes: 18, inList: false },
        { key: K2, name: null, place: "NV", holes: 18, inList: false },
      ],
    });
  });
});

describe("parseAddLine", () => {
  const ok = {
    add: 1, added: [added(K1), added(K2, { class: "RUN-degraded", flags: ["NO_TEES", "SHORT_HOLE_2"] })], already: [K3], notAdded: [{ key: "44444444-4444-4444-8444-444444444444", class: "SKIP-needs-seed", flags: ["NEEDS_SEED"] }],
    rows: 12, worklistSha256: SHA,
  };
  it("accepts the contract example, with and without notAdded", () => {
    const r = parseAddLine(line(ok));
    expect(r).toMatchObject({ rows: 12, sha: SHA, already: [K3] });
    expect(r?.added).toHaveLength(2);
    expect(r?.notAdded).toHaveLength(1);
    const none: Record<string, unknown> = { ...ok };
    delete none.notAdded;
    expect(parseAddLine(line(none))?.notAdded).toEqual([]);
  });
  it("the response drops the sha and the already keys, keeps counts", () => {
    const r = toAddResponse("grp/a", parseAddLine(line(ok))!);
    expect(r).toEqual({
      run: "grp/a", rows: 12, already: 1,
      added: [
        { key: K1, name: "Club A · Links", place: "Reno, NV", cls: "RUN", flags: [] },
        { key: K2, name: "Club A · Links", place: "Reno, NV", cls: "RUN-degraded", flags: ["NO_TEES", "SHORT_HOLE_2"] },
      ],
      notAdded: [{ key: "44444444-4444-4444-8444-444444444444", cls: "SKIP-needs-seed", flags: ["NEEDS_SEED"] }],
    });
    expect(JSON.stringify(r)).not.toContain(SHA);
  });
  it("refuses everything else", () => {
    const flagged = (flags: unknown) => ({ ...ok, added: [added(K1, { flags })] });
    const many = (n: number) => Array.from({ length: n }, () => added(K1));
    const cases: string[] = [
      "", "x", line(ok) + line(ok), line({ ...ok, add: 2 }), line({ ...ok, add: undefined }), line({ ...ok, rows: -1 }), line({ ...ok, rows: 1.2 }),
      line({ ...ok, worklistSha256: "A".repeat(64) }), line({ ...ok, worklistSha256: "a".repeat(63) }), line({ ...ok, worklistSha256: 5 }),
      line({ ...ok, added: [added("bad")] }), line({ ...ok, added: [added(K1, { class: "RUN-unknown" })] }), line({ ...ok, added: [added(K1, { class: "SKIP-needs-seed" })] }),
      line({ ...ok, added: [added(K1, { class: "run" })] }), line(flagged("NO_TEES")), line(flagged(["lower"])), line(flagged(["WITH SPACE"])), line(flagged(["A".repeat(41)])),
      line(flagged([""])), line(flagged([5])), line(flagged(Array.from({ length: 21 }, () => "FLAG"))),
      line({ ...ok, added: many(11) }), line({ ...ok, already: Array.from({ length: 11 }, () => K1) }), line({ ...ok, already: ["bad"] }),
      line({ ...ok, notAdded: Array.from({ length: 11 }, () => ({ key: K1, class: "SKIP-needs-seed", flags: [] })) }),
      line({ ...ok, notAdded: [{ key: K1, class: "RUN-x", flags: [] }] }), line({ ...ok, notAdded: [{ key: "bad", class: "RUN", flags: [] }] }),
      line({ ...ok, notAdded: "x" }), line({ ...ok, added: [added(K1, { club: 4 })] }),
    ];
    for (const c of cases) expect(parseAddLine(c)).toBeNull();
  });
  it("20 flags and 10 entries are accepted", () => {
    const flags = Array.from({ length: 20 }, (_, i) => `F${i}`);
    expect(parseAddLine(line({ ...ok, added: Array.from({ length: 10 }, () => added(K1, { flags })), already: [] }))?.added).toHaveLength(10);
  });
});

describe("refusalSentence", () => {
  const err = (reason: string) => `worklist_tool refused: ${reason}\n`;
  it("maps the known reasons to fixed sentences", () => {
    expect(refusalSentence(2, err("id secret not available"))).toBe(ID_SECRET_SENTENCE);
    expect(refusalSentence(2, err("work list changed while adding"))).toBe(CHANGED_SENTENCE);
    expect(ID_SECRET_SENTENCE).toBe("The id secret is not available to the console.");
    expect(CHANGED_SENTENCE).toBe("The work list changed while adding. Try again.");
  });
  it("any other reason gives the generic sentence and none of its text", () => {
    const marker = "MARKER-VENDOR-ID-777 /private/path";
    const out = refusalSentence(2, err(`unknown key ${marker}`));
    expect(out).toBe(GENERIC_REFUSAL);
    expect(out).not.toContain("MARKER");
    expect(GENERIC_REFUSAL).toBe("The work list tool refused the request.");
  });
  it("finds the line among other stderr lines", () => {
    expect(refusalSentence(2, `warning: x\n${err("work list changed while adding")}`)).toBe(CHANGED_SENTENCE);
  });
  it("is null without exit code 2 or without the prefix", () => {
    expect(refusalSentence(1, err("id secret not available"))).toBeNull();
    expect(refusalSentence(0, err("id secret not available"))).toBeNull();
    expect(refusalSentence(null, err("id secret not available"))).toBeNull();
    expect(refusalSentence(2, "usage: worklist_tool.py search\nerror: bad\n")).toBeNull();
    expect(refusalSentence(2, "  worklist_tool refused: id secret not available")).toBeNull();
  });
});
