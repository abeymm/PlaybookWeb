import { describe, it, expect } from "vitest";
import { isPlaceholder } from "../placeholder";

describe("isPlaceholder", () => {
  it("is true only for a whole [bracketed] string", () => {
    expect(isPlaceholder("[Registration hours]")).toBe(true);
    expect(isPlaceholder("  [x]  ")).toBe(true);
    expect(isPlaceholder("Pre-order [soon]")).toBe(false);
    expect(isPlaceholder("[open")).toBe(false);
    expect(isPlaceholder("open]")).toBe(false);
    expect(isPlaceholder("")).toBe(false);
  });
});
