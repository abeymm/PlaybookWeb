import { describe, it, expect } from "vitest";
import {
  buildBulkSpec, buildSearchSpec, parseBulkLine, refusalSentence, toBulkResponse, validateFilter, validateSearch,
  MAX_BULK, MAX_BULK_SAMPLE, GENERIC_REFUSAL, BULK_OLD_SENTENCE, STATE_OLD_SENTENCE, QUERY_EMPTY_SENTENCE, SELECTION_CHANGED_SENTENCE, LIST_TOO_LONG_SENTENCE, NO_TOOL, NOT_CSV, OWN_COLUMNS,
} from "../worklistTool";
import type { CheckedPaths } from "../control";
import { K1, K2 } from "./helpers";

const checked: CheckedPaths = { python: "/py/python", script: "/code/golfapi/batch_us.py", cwd: "/code" };
const paths = { worklist: "/data/list.csv", dbDir: "/data/db", toolIsFile: true };
const CONF = "c".repeat(64);
const line = (o: unknown): string => JSON.stringify(o) + "\n";
const item = (key: string, over: Record<string, unknown> = {}) => ({ key, club: "Club A", course: "Links", city: "Reno", state: "NV", ...over });
const good = (over: Record<string, unknown> = {}) => ({
  bulk: 1, matched: 10, already: 2, notRunnable: 3, add: 4, remaining: 1, confirm: CONF, sample: [item(K1), item(K2)], rows: 20, dryRun: true, namesWritten: false, ...over,
});
const base = ["-B", "-u", "/code/golfapi/worklist_tool.py", "add", "--db-dir", "/data/db", "--worklist", "/data/list.csv", "--only-runnable"];

describe("validateFilter", () => {
  it("a state alone is allowed; a name alone is allowed; both", () => {
    expect(validateFilter(undefined, "NV")).toBeNull();
    expect(validateFilter("", "NV")).toBeNull();
    expect(validateFilter("   ", "NV")).toBeNull();
    expect(validateFilter("links", undefined)).toBeNull();
    expect(validateFilter("links", "NV")).toBeNull();
  });
  it("neither gives the fixed sentence", () => {
    expect(validateFilter(undefined, undefined)).toBe("Type a name or choose a state.");
    expect(validateFilter("", undefined)).toBe("Type a name or choose a state.");
    expect(validateFilter("  ", undefined)).toBe("Type a name or choose a state.");
  });
  it("a bad state is refused, also with no name", () => {
    for (const s of ["", "nv", "N", "NVV", "N1"]) {
      expect(validateFilter("links", s)).toEqual(expect.any(String));
      expect(validateFilter(undefined, s)).toEqual(expect.any(String));
    }
  });
  it("a non-empty query follows the old rule", () => {
    expect(validateFilter("a", "NV")).toBe("Type 2 to 80 characters.");
    expect(validateFilter("x".repeat(81), undefined)).toBe("Type 2 to 80 characters.");
    expect(validateFilter("--db-dir x", undefined)).toEqual(expect.any(String));
    expect(validateFilter("ab\ncd", undefined)).toEqual(expect.any(String));
  });
  it("validateSearch uses it: search by state alone is valid", () => {
    expect(validateSearch({ state: "NV" })).toBeNull();
    expect(validateSearch({ query: "", state: "NV" })).toBeNull();
    expect(validateSearch({})).toBe("Type a name or choose a state.");
  });
});

describe("buildSearchSpec with a state only", () => {
  it("omits --query", () => {
    const s = buildSearchSpec(checked, paths, { state: "NV" });
    expect(s).toEqual({ command: "/py/python", cwd: "/code", args: ["-B", "-u", "/code/golfapi/worklist_tool.py", "search", "--db-dir", "/data/db", "--worklist", "/data/list.csv", "--state", "NV", "--limit", "50"] });
    const t = buildSearchSpec(checked, paths, { query: "  ", state: "NV" });
    expect((t as { args: string[] }).args).not.toContain("--query");
  });
  it("keeps --query when there is one", () => {
    const s = buildSearchSpec(checked, paths, { query: " ab ", state: "NV" });
    expect((s as { args: string[] }).args).toEqual([...base.slice(0, 3), "search", "--db-dir", "/data/db", "--worklist", "/data/list.csv", "--query", "ab", "--state", "NV", "--limit", "50"]);
  });
});

describe("buildBulkSpec", () => {
  it("constants", () => {
    expect(MAX_BULK).toBe(500);
    expect(MAX_BULK_SAMPLE).toBe(50);
  });
  it("plan: --dry-run, no --expect", () => {
    expect(buildBulkSpec(checked, paths, { query: " ab ", state: "NV" }, "plan")).toEqual({
      command: "/py/python", cwd: "/code", args: [...base, "--query", "ab", "--state", "NV", "--max", "500", "--dry-run"],
    });
    expect(buildBulkSpec(checked, paths, { state: "NV" }, "plan")).toMatchObject({ args: [...base, "--state", "NV", "--max", "500", "--dry-run"] });
    expect(buildBulkSpec(checked, paths, { query: "ab" }, "plan")).toMatchObject({ args: [...base, "--query", "ab", "--max", "500", "--dry-run"] });
  });
  it("add: --expect with the confirm, no --dry-run, never --key", () => {
    const s = buildBulkSpec(checked, paths, { query: "ab", state: "NV", confirm: CONF }, "add");
    expect(s).toEqual({ command: "/py/python", cwd: "/code", args: [...base, "--query", "ab", "--state", "NV", "--max", "500", "--expect", CONF] });
    expect((s as { args: string[] }).args).not.toContain("--key");
  });
  it("same refusals as add: no tool, own columns, not csv", () => {
    expect(buildBulkSpec(checked, { ...paths, toolIsFile: false }, { state: "NV" }, "plan")).toBe(NO_TOOL);
    expect(buildBulkSpec(checked, { ...paths, ownColumns: true }, { state: "NV" }, "plan")).toBe(OWN_COLUMNS);
    expect(buildBulkSpec(checked, { ...paths, worklist: "/data/list.tsv" }, { state: "NV" }, "plan")).toBe(NOT_CSV);
  });
  it("a bad filter gives the filter sentence", () => {
    expect(buildBulkSpec(checked, paths, {}, "plan")).toBe("Type a name or choose a state.");
    expect(buildBulkSpec(checked, paths, { state: "nv" }, "plan")).toEqual(expect.any(String));
    expect(buildBulkSpec(checked, paths, { query: "--x" }, "plan")).toEqual(expect.any(String));
  });
  it("the real add needs a 64 lower hex confirm", () => {
    for (const c of [undefined, "", "c".repeat(63), "C".repeat(64), "g".repeat(64), `${CONF}\n`]) {
      expect(buildBulkSpec(checked, paths, { state: "NV", confirm: c }, "add")).toBe("Open the preview again.");
    }
  });
  it("a confirm in plan mode is ignored", () => {
    const s = buildBulkSpec(checked, paths, { state: "NV", confirm: CONF }, "plan") as { args: string[] };
    expect(s.args).not.toContain("--expect");
  });
});

describe("parseBulkLine", () => {
  it("accepts a good line (names cleaned)", () => {
    const r = parseBulkLine(line(good({ sample: [item(K1, { club: "A‮B" }), item(K2, { city: null })] })), true);
    expect(r).toMatchObject({ matched: 10, already: 2, notRunnable: 3, add: 4, remaining: 1, confirm: CONF, rows: 20, dryRun: true });
    expect(r?.sample).toEqual([item(K1, { club: "AB" }), item(K2, { city: null })]);
  });
  it("accepts the real-add line and an empty sample", () => {
    expect(parseBulkLine(line(good({ dryRun: false, sample: [] })), false)).not.toBeNull();
    expect(parseBulkLine(line(good({ matched: 0, already: 0, notRunnable: 0, add: 0, remaining: 0, sample: [] })), true)).not.toBeNull();
  });
  const rejects: [string, Record<string, unknown>][] = [
    ["bulk not 1", { bulk: 2 }], ["bulk missing", { bulk: undefined }],
    ["negative count", { matched: -1, already: 2, notRunnable: 3, add: 4, remaining: 1 }],
    ["fractional count", { add: 4.5, matched: 10.5 }],
    ["count as string", { matched: "10" }],
    ["invariant broken", { matched: 11 }],
    ["add over 500", { matched: 501, already: 0, notRunnable: 0, add: 501, remaining: 0 }],
    ["rows not a count", { rows: -1 }],
    ["bad confirm (short)", { confirm: "c".repeat(63) }],
    ["bad confirm (upper)", { confirm: "C".repeat(64) }],
    ["confirm missing", { confirm: undefined }],
    ["dryRun mismatch", { dryRun: false }],
    ["dryRun not boolean", { dryRun: "true" }],
    ["sample not an array", { sample: "x" }],
    ["sample longer than add", { add: 1, matched: 7, remaining: 1, already: 2, notRunnable: 3, sample: [item(K1), item(K2)] }],
    ["bad key in sample", { sample: [item("nope")] }],
    ["sample item not an object", { sample: [5] }],
    ["sample name of the wrong type", { sample: [item(K1, { club: 5 })] }],
  ];
  for (const [name, over] of rejects) it(`rejects: ${name}`, () => expect(parseBulkLine(line(good(over)), true)).toBeNull());
  it("rejects a sample over 50 even when add allows it", () => {
    const sample = Array.from({ length: 51 }, (_, i) => item(`${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`));
    expect(parseBulkLine(line(good({ matched: 100, already: 0, notRunnable: 0, add: 100, remaining: 0, sample })), true)).toBeNull();
    expect(parseBulkLine(line(good({ matched: 100, already: 0, notRunnable: 0, add: 100, remaining: 0, sample: sample.slice(0, 50) })), true)).not.toBeNull();
  });
  it("rejects two lines, extra text, empty, a non-object", () => {
    expect(parseBulkLine(line(good()) + line(good()), true)).toBeNull();
    expect(parseBulkLine("note\n" + line(good()), true)).toBeNull();
    expect(parseBulkLine("", true)).toBeNull();
    expect(parseBulkLine("[1]\n", true)).toBeNull();
  });
});

describe("toBulkResponse", () => {
  it("has exactly the page fields; no id, no hash of a file, no namesWritten", () => {
    const l = parseBulkLine(line(good({ sample: [item(K1), item(K2, { club: null, city: null })] })), true);
    expect(l).not.toBeNull();
    const r = toBulkResponse("grp/a", l!);
    expect(r).toEqual({
      run: "grp/a", matched: 10, already: 2, cannotRun: 3, add: 4, remaining: 1, confirm: CONF, rows: 20, dryRun: true,
      sample: [{ key: K1, name: "Club A · Links", place: "Reno, NV" }, { key: K2, name: "Links", place: "NV" }],
    });
    expect(Object.keys(r).sort()).toEqual(["add", "already", "cannotRun", "confirm", "dryRun", "matched", "remaining", "rows", "run", "sample"]);
  });
});

describe("refusal mapping for bulk", () => {
  const err = (r: string): string => `worklist_tool refused: ${r}\n`;
  it("the two new reasons", () => {
    expect(refusalSentence(2, err("selection changed since the preview (nothing written)"))).toBe(SELECTION_CHANGED_SENTENCE);
    expect(SELECTION_CHANGED_SENTENCE).toBe("The matching courses or the list changed after the preview. Open the preview again.");
    expect(refusalSentence(2, err("list too long for the names file (nothing written)"))).toBe(LIST_TOO_LONG_SENTENCE);
    expect(LIST_TOO_LONG_SENTENCE).toBe("This would make the list too long for the board to show course names. Choose a narrower filter.");
  });
  it("a name with no letters or digits gets its own sentence", () => {
    expect(refusalSentence(2, err("query is empty"))).toBe(QUERY_EMPTY_SENTENCE);
    expect(QUERY_EMPTY_SENTENCE).toBe("Type a name with letters or digits, or leave the name empty and choose a state.");
  });
  it("an old tool: the exact argparse reasons", () => {
    expect(refusalSentence(2, err("the following arguments are required: --key"))).toBe(BULK_OLD_SENTENCE);
    expect(BULK_OLD_SENTENCE).toBe("This run's pipeline code has no bulk add yet.");
    expect(refusalSentence(2, err("the following arguments are required: --query"))).toBe(STATE_OLD_SENTENCE);
    expect(STATE_OLD_SENTENCE).toBe("This run's pipeline code cannot search by state alone yet. Type a name too.");
  });
  it("the new tool's own reasons for a console bug stay generic", () => {
    for (const r of ["give a query or a state", "state must be two letters", "max must be 1 to 500", "give --expect from a dry run", "expect must be 64 hex characters", "give keys or a filter, not both", "give keys or a filter"]) {
      expect(refusalSentence(2, err(r))).toBe(GENERIC_REFUSAL);
    }
  });
  it("near misses and unknown reasons are generic; text is not passed on", () => {
    expect(refusalSentence(2, err("the following arguments are required: --key, --x"))).toBe(GENERIC_REFUSAL);
    expect(refusalSentence(2, err("the following arguments are required: --db-dir, --key"))).toBe(GENERIC_REFUSAL);
    expect(refusalSentence(2, err("selection changed since the preview"))).toBe(GENERIC_REFUSAL);
    expect(refusalSentence(2, err("something /secret/path"))).toBe(GENERIC_REFUSAL);
  });
});
