import { describe, it, expect } from "vitest";
import { holeProgress } from "../holes";

describe("holeProgress", () => {
  const start = 1000;
  it("splits done and kept, sorted, ignoring other names", () => {
    const entries = [
      { name: "03.json", mtimeMs: 2000 }, { name: "01.json", mtimeMs: 1000 }, { name: "02.json", mtimeMs: 500 },
      { name: "notes.txt", mtimeMs: 5000 }, { name: "1.json", mtimeMs: 5000 }, { name: "01.json.tmp", mtimeMs: 5000 },
      { name: "010.json", mtimeMs: 500 }, { name: "100.json", mtimeMs: 5000 }, { name: "00.json", mtimeMs: 5000 },
    ];
    expect(holeProgress(entries, start, 18)).toEqual({ expected: 18, done: [1, 3], kept: [2], lastHole: 3, lastKeptHole: 2 });
  });
  it("handles empty input and unknown expected", () => {
    expect(holeProgress([], start, null)).toEqual({ expected: null, done: [], kept: [], lastHole: null, lastKeptHole: null });
  });
  it("an unparsable attempt start makes everything kept", () => {
    expect(holeProgress([{ name: "01.json", mtimeMs: 5 }], Number.NaN, 1).kept).toEqual([1]);
  });
  it("lastHole is the newest done file; a tie goes to the higher number", () => {
    const e = [{ name: "02.json", mtimeMs: 3000 }, { name: "05.json", mtimeMs: 2000 }, { name: "04.json", mtimeMs: 3000 }, { name: "01.json", mtimeMs: 9000 }];
    expect(holeProgress(e, start, 9)).toMatchObject({ done: [1, 2, 4, 5], lastHole: 1, lastKeptHole: null });
    expect(holeProgress(e.slice(0, 3), start, 9).lastHole).toBe(4);
  });
  it("lastKeptHole is the newest kept file, with the same tie rule, independent of done", () => {
    const e = [{ name: "07.json", mtimeMs: 500 }, { name: "03.json", mtimeMs: 900 }, { name: "08.json", mtimeMs: 900 }, { name: "09.json", mtimeMs: 1500 }];
    expect(holeProgress(e, start, 9)).toMatchObject({ kept: [3, 7, 8], lastKeptHole: 8, lastHole: 9 });
  });
  it("both are null with no files, and lastHole is null when nothing is done", () => {
    expect(holeProgress([{ name: "02.json", mtimeMs: 1 }], start, 2)).toMatchObject({ lastHole: null, lastKeptHole: 2 });
  });
});
