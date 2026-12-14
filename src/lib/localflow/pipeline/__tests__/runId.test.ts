import { describe, expect, it } from "vitest";
import { isValidRunId as fromPaths } from "../paths";
import { isValidRunId as fromRunId } from "../runId";

describe("runId", () => {
  it("paths.ts re-exports the same function", () => {
    expect(fromPaths).toBe(fromRunId);
  });
});
