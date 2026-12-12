import { describe, it, expect } from "vitest";
import { namesFileOf, parseListNames } from "../listNames";
import { K1, K2 } from "./helpers";

const file = (courses: unknown, names: unknown = 1): string => JSON.stringify({ names, courses });
const all = () => true;

describe("namesFileOf", () => {
  it("appends the literal .names.json to the list path", () => {
    expect(namesFileOf("/x/worklist-x.csv")).toBe("/x/worklist-x.csv.names.json");
    expect(namesFileOf("a.csv").endsWith(".names.json")).toBe(true);
  });
});

describe("parseListNames", () => {
  it("reads good entries and ignores city and state", () => {
    const m = parseListNames(file({ [K1]: { name: "Pebble Links", city: "Reno", state: "NV" }, [K2]: { name: "Desert Pines" } }), all);
    expect([...m]).toEqual([[K1, "Pebble Links"], [K2, "Desert Pines"]]);
  });
  it("wrong shape gives an empty map", () => {
    for (const t of [file({ [K1]: { name: "A" } }, 2), file([{ name: "A" }]), file(null), "[]", "null", "42", JSON.stringify({ courses: { [K1]: { name: "A" } } })]) {
      expect(parseListNames(t, all).size, t).toBe(0);
    }
  });
  it("not JSON gives an empty map and does not throw", () => {
    expect(parseListNames("{not json", all).size).toBe(0);
    expect(parseListNames("", all).size).toBe(0);
  });
  it("drops a key that is not a valid course key", () => {
    const m = parseListNames(file({ "VENDORID-AAA-111": { name: "A" }, "__proto__": { name: "B" }, [K1]: { name: "C" } }), all);
    expect([...m.keys()]).toEqual([K1]);
  });
  it("drops a key that is not in the work list", () => {
    const m = parseListNames(file({ [K1]: { name: "A" }, [K2]: { name: "B" } }), (k) => k === K2);
    expect([...m]).toEqual([[K2, "B"]]);
  });
  it("cuts a 10,000-character name", () => {
    const m = parseListNames(file({ [K1]: { name: "x".repeat(10_000) } }), all);
    expect(m.get(K1)?.length).toBe(120);
  });
  it("strips bidi and zero-width characters and drops a name that is empty after that", () => {
    const m = parseListNames(file({ [K1]: { name: "‮Pebble​ Links⁦" }, [K2]: { name: "​‮" } }), all);
    expect(m.get(K1)).toBe("Pebble Links");
    expect(m.has(K2)).toBe(false);
  });
  it("drops entries whose name is missing or not a string, or whose value is not an object", () => {
    const m = parseListNames(file({ [K1]: { name: 5 }, [K2]: "Desert" }), all);
    expect(m.size).toBe(0);
    expect(parseListNames(file({ [K1]: {} }), all).size).toBe(0);
  });
});
