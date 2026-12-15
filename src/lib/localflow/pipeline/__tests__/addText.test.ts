import { describe, it, expect } from "vitest";
import { ADD_ALL_LABEL, BULK_WAIT_TEXT, bulkPreviewLines, bulkResultLines, filterProblem, sampleMoreLine, sampleRowText, addLabel, addedLine, alreadyLine, addedRowText, flagsText, notAddedRows, queryProblem, resultLines, showingText, stateProblem, MAX_PICK, UP_TO, USE_RUN_LIST, ADDING_TEXT, NO_COURSE_FOUND, DEGRADED_TEXT } from "../addText";
import type { AddResponse, BulkResponse } from "../types";
import { MAX_BULK } from "../worklistTool";

const K = "11111111-1111-4111-8111-111111111111";
const res = (over: Partial<AddResponse> = {}): AddResponse => ({ run: "r", rows: 5, added: [], already: 0, notAdded: [], ...over });

describe("addText", () => {
  it("fixed sentences", () => {
    expect(MAX_PICK).toBe(10);
    expect(UP_TO).toBe("Up to 10 at a time.");
    expect(USE_RUN_LIST).toBe("Use Run the list… to run them.");
    expect(ADDING_TEXT).toBe("Checking and adding… this takes about 10 seconds.");
    expect(NO_COURSE_FOUND).toBe("No course found.");
    expect(DEGRADED_TEXT).toBe("can run, with gaps");
  });
  it("singular and plural add label", () => {
    expect(addLabel(1)).toBe("Add 1 course");
    expect(addLabel(3)).toBe("Add 3 courses");
  });
  it("showing line only when cut", () => {
    expect(showingText(5, 5)).toBeNull();
    expect(showingText(0, 0)).toBeNull();
    expect(showingText(50, 212)).toBe("Showing 50 of 212");
  });
  it("added and already lines", () => {
    expect(addedLine(2)).toBe("Added 2.");
    expect(alreadyLine(0)).toBeNull();
    expect(alreadyLine(3)).toBe("Already in the list: 3.");
  });
  it("not-added rows name the course and give the reason in plain words, flag name after it", () => {
    const names = new Map<string, string | null>([[K, "Club A · Links"]]);
    expect(notAddedRows([], names)).toEqual([]);
    expect(notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: ["NO_COORDS"] }], names)).toEqual([
      { text: "Not added (cannot run yet): Club A · Links — no seed points", small: "NO_COORDS" },
    ]);
    expect(notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: ["COORD_BLANK", "ODD_FLAG"] }], names)[0]).toEqual({
      text: "Not added (cannot run yet): Club A · Links — a seed point is blank", small: "COORD_BLANK, ODD_FLAG",
    });
  });
  it("every known flag has its reason; an unknown flag shows its name only", () => {
    const want: Record<string, string> = {
      NO_COORDS: "no seed points", COORD_BLANK: "a seed point is blank", COORD_ZERO: "a seed point is zero", COORD_RANGE: "a seed point is out of range",
      HOLE_UNSEEDABLE: "a hole has no usable seed points", FAR_POINT: "a seed point lies far from the course", HOLE_COUNT_ODD: "unusual number of holes",
    };
    for (const [f, r] of Object.entries(want)) expect(notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: [f] }], new Map())[0].text).toBe("Not added (cannot run yet): 1 course — " + r);
    expect(notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: ["MYSTERY"] }], new Map())[0]).toEqual({ text: "Not added (cannot run yet): 1 course", small: "MYSTERY" });
    expect(notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: [] }], new Map())[0]).toEqual({ text: "Not added (cannot run yet): 1 course", small: null });
  });
  it("a name that is null falls back to 1 course; the key never shows", () => {
    const r = notAddedRows([{ key: K, cls: "SKIP-needs-seed", flags: ["NO_COORDS"] }], new Map([[K, null]]));
    expect(r[0].text).toContain("1 course");
    expect(JSON.stringify(r)).not.toContain(K);
  });
  it("added course text separates name and place", () => {
    expect(addedRowText({ key: K, name: "Silverado Golf and Country Club", place: "Zephyrhills, FL", cls: "RUN", flags: [] })).toBe("Silverado Golf and Country Club — Zephyrhills, FL");
    expect(addedRowText({ key: K, name: null, place: null, cls: "RUN", flags: [] })).toBe("Name not known");
    expect(addedRowText({ key: K, name: "N", place: null, cls: "RUN", flags: [] })).toBe("N");
  });
  it("flags text", () => {
    expect(flagsText([])).toBeNull();
    expect(flagsText(["A", "B"])).toBe("A, B");
  });
  it("result lines in order; the run-the-list line only when something was added", () => {
    const names = new Map<string, string | null>([[K, "N"]]);
    const text = (r: AddResponse) => resultLines(r, names).map((l) => l.text);
    expect(text(res({ added: [{ key: K, name: "N", place: null, cls: "RUN", flags: [] }], already: 2, notAdded: [{ key: K, cls: "SKIP-needs-seed", flags: [] }] }))).toEqual([
      "Added 1.", "Already in the list: 2.", "Not added (cannot run yet): N", USE_RUN_LIST,
    ]);
    expect(text(res())).toEqual(["Added 0."]);
    expect(text(res({ already: 1 }))).toEqual(["Added 0.", "Already in the list: 1."]);
  });
  it("query and state problems", () => {
    expect(queryProblem("ab")).toBeNull();
    expect(queryProblem(" a ")).toEqual(expect.any(String));
    expect(queryProblem("-ab")).toEqual(expect.any(String));
    expect(queryProblem("ab\ncd")).toEqual(expect.any(String));
    expect(stateProblem("")).toBeNull();
    expect(stateProblem("NV")).toBeNull();
    expect(stateProblem("nv")).toEqual(expect.any(String));
  });
});

describe("bulk add texts", () => {
  const bulk = (over: Partial<BulkResponse> = {}): BulkResponse => ({
    run: "r", matched: 10, already: 2, cannotRun: 3, add: 4, remaining: 1, confirm: "c".repeat(64), sample: [], rows: 9, dryRun: true, ...over,
  });
  it("fixed sentences", () => {
    expect(ADD_ALL_LABEL).toBe("Add all that match…");
    expect(BULK_WAIT_TEXT).toBe("Checking the matching courses… this takes about 10 seconds.");
    expect(MAX_BULK).toBe(500);
  });
  it("filterProblem: a state alone is enough; neither is a sentence; the name rule is unchanged", () => {
    expect(filterProblem("", "NV")).toBeNull();
    expect(filterProblem("", undefined)).toBe("Type a name or choose a state.");
    expect(filterProblem("  ", undefined)).toBe("Type a name or choose a state.");
    expect(filterProblem("a", "NV")).toBe(queryProblem("a"));
    expect(filterProblem("ab", undefined)).toBeNull();
    expect(filterProblem("ab", "nv")).toEqual(expect.any(String));
  });
  it("preview lines in order", () => {
    expect(bulkPreviewLines(bulk())).toEqual([
      "10 courses match.", "2 already in the list.", "3 cannot run yet.", "This adds 4 courses.",
      "At most 500 are added at a time. 1 more will remain; use Add all that match… again for them.",
    ]);
  });
  it("singular and zero cases", () => {
    expect(bulkPreviewLines(bulk({ matched: 1, already: 0, cannotRun: 0, add: 1, remaining: 0 }))).toEqual(["1 course matches.", "This adds 1 course."]);
    expect(bulkPreviewLines(bulk({ matched: 5, already: 5, cannotRun: 0, add: 0, remaining: 0 }))).toEqual(["5 courses match.", "5 already in the list.", "Nothing to add."]);
    expect(bulkPreviewLines(bulk({ matched: 0, already: 0, cannotRun: 0, add: 0, remaining: 0 }))).toEqual(["0 courses match.", "Nothing to add."]);
    expect(bulkPreviewLines(bulk({ matched: 2, already: 0, cannotRun: 1, add: 1, remaining: 0 }))).toEqual(["2 courses match.", "1 cannot run yet.", "This adds 1 course."]);
    expect(bulkPreviewLines(bulk({ remaining: 2, add: 4 })).at(-1)).toContain("2 more will remain");
  });
  it("the confirm button label is the add label", () => {
    expect(addLabel(1)).toBe("Add 1 course");
    expect(addLabel(250)).toBe("Add 250 courses");
  });
  it("and X more", () => {
    expect(sampleMoreLine(120, 50)).toBe("and 70 more");
    expect(sampleMoreLine(50, 50)).toBeNull();
    expect(sampleMoreLine(3, 3)).toBeNull();
    expect(sampleMoreLine(0, 0)).toBeNull();
  });
  it("sample row text: name, then the place", () => {
    expect(sampleRowText({ name: "N", place: "Reno, NV" })).toBe("N — Reno, NV");
    expect(sampleRowText({ name: null, place: null })).toBe("Name not known");
    expect(sampleRowText({ name: "N", place: null })).toBe("N");
  });
  it("result lines", () => {
    const r = (o: Partial<BulkResponse>) => bulkResultLines(bulk({ dryRun: false, ...o }));
    expect(r({ add: 4, already: 2, cannotRun: 3, remaining: 1 })).toEqual([
      "Added 4.", "Already in the list: 2.", "Not added (cannot run yet): 3.", "1 more match this filter. Add again for them.", USE_RUN_LIST,
    ]);
    expect(r({ add: 0, already: 0, cannotRun: 0, remaining: 0 })).toEqual(["Added 0."]);
    expect(r({ add: 1, already: 0, cannotRun: 0, remaining: 0 })).toEqual(["Added 1.", USE_RUN_LIST]);
    expect(r({ add: 0, already: 1, cannotRun: 0, remaining: 7 })).toEqual(["Added 0.", "Already in the list: 1.", "7 more match this filter. Add again for them."]);
  });
});
