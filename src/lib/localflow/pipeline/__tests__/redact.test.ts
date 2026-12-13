import { describe, it, expect } from "vitest";
import { redactIds, redactValues, safeToken } from "../redact";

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

describe("safeToken", () => {
  it("passes plain tokens", () => {
    for (const t of ["ACCEPT-minor", "TEE_CARD_MISMATCH", "ok", "failed", "a.b:c-d", "x1234y"]) expect(safeToken(t), t).toBe(t);
  });
  it("rejects spaces, long digit runs, long strings, non-strings and empty", () => {
    for (const v of ["REJECT id 123456", "123456", "x98765y", "a".repeat(70), "", "1abc", "-x", 5, null, undefined, {}]) {
      expect(safeToken(v), String(v)).toBeNull();
    }
  });
  it("allows 64 characters and a digit run of 4", () => {
    expect(safeToken("a".repeat(64))).toBe("a".repeat(64));
    expect(safeToken("a1234")).toBe("a1234");
    expect(safeToken("a12345")).toBeNull();
  });
});

describe("redactValues: short values are matched as whole tokens only", () => {
  it("a value of 4 or more characters is hidden anywhere", () => {
    expect(redactValues("see golf-archive-2 now", ["golf-archive"])).toBe("see <id hidden>-2 now");
  });
  it("a value of 1 to 3 characters is hidden only as a whole token", () => {
    const text = "pb1 failed; me: cannot reach (pb1) for me.me; message from name, some pb12, ab-pb1";
    expect(redactValues(text, ["pb1", "me"])).toBe("<id hidden> failed; <id hidden>: cannot reach (<id hidden>) for <id hidden>.<id hidden>; message from name, some pb12, ab-<id hidden>");
  });
  it("longest first, empty values ignored, regex characters are plain text", () => {
    expect(redactValues("s3://pb1/ab/x and pb1", ["pb1", "s3://pb1/ab/x", "", "a.c"])).toBe("<id hidden> and <id hidden>");
    expect(redactValues("abc a.c", ["a.c"])).toBe("abc <id hidden>");
  });
});
