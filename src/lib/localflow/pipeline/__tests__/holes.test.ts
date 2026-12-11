import { describe, it, expect } from "vitest";
import { holeProgress } from "../holes";

describe("holeProgress", () => {
  const start = 1000;
  it("splits done and kept, sorted, ignoring other names", () => {
    const entries = [
      { name: "03.json", mtimeMs: 2000 }, { name: "01.json", mtimeMs: 1000 }, { name: "02.json", mtimeMs: 500 },
      { name: "notes.txt", mtimeMs: 5000 }, { name: "1.json", mtimeMs: 5000 }, { name: "01.json.tmp", mtimeMs: 5000 },
      { name: "010.json", mtimeMs: 500 },
    ];
    expect(holeProgress(entries, start, 18)).toEqual({ expected: 18, done: [1, 3], kept: [2, 10] });
  });
  it("handles empty input and unknown expected", () => {
    expect(holeProgress([], start, null)).toEqual({ expected: null, done: [], kept: [] });
  });
  it("an unparsable attempt start makes everything kept", () => {
    expect(holeProgress([{ name: "01.json", mtimeMs: 5 }], Number.NaN, 1).kept).toEqual([1]);
  });
});
