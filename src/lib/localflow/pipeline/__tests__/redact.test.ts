import { describe, it, expect } from "vitest";
import { redactIds } from "../redact";

describe("redactIds", () => {
  it("replaces every occurrence", () => {
    expect(redactIds("a FAKE-VENDOR-1 b FAKE-VENDOR-1", ["FAKE-VENDOR-1"])).toBe("a <id hidden> b <id hidden>");
  });
  it("ignores empty and short ids", () => {
    expect(redactIds("abc a", ["", "abc"])).toBe("abc a");
  });
  it("handles several ids, longer first, and regex characters", () => {
    expect(redactIds("X.Y+1 and X.Y+12", ["X.Y+1", "X.Y+12"])).toBe("<id hidden> and <id hidden>");
  });
  it("hides flag values in both forms and in a printed list", () => {
    const t = "run --golfapi-course-id SECRET9 --id-secret=TOPSECRET --other 5 ['--id-secret', 'HUSH1', '--golfapi-course-id=Z123']";
    const out = redactIds(t, []);
    expect(out).not.toMatch(/SECRET9|TOPSECRET|HUSH1|Z123/);
    expect(out).toContain("--other 5");
    expect(out).toContain("--golfapi-course-id <id hidden>");
    expect(out).toContain("--id-secret=<id hidden>");
  });
});
