import { describe, it, expect } from "vitest";
import { summariseQc, groupFindingsByTier } from "../qc";
import { isSimplePolygon } from "../parse";
import { loadCourse } from "../server";
import { FIXTURE_ROOT, K1 } from "./helpers";

describe("summariseQc (real shape)", () => {
  it("reads evidence, tier, value, threshold and tolerates missing fields", () => {
    const s = summariseQc({
      verdict: "HOLD", findings: [
        { code: "A", tier: "MAJOR", hole: 7, value: 1.5, threshold: [0.9, 1.1], evidence: "e1" },
        { code: "B", tier: "INFO", value: -3, threshold: null, evidence: "e2" },
        { code: "C", tier: "WEIRD", hole: null },
        "junk",
      ],
    });
    expect(s?.verdict).toBe("HOLD");
    expect(s?.findingCount).toBe(4);
    expect(s?.findings[0]).toEqual({ code: "A", tier: "MAJOR", hole: 7, value: 1.5, threshold: [0.9, 1.1], evidence: "e1" });
    expect(s?.findings[1]).toMatchObject({ hole: null, threshold: null, tier: "INFO" });
    expect(s?.findings[2]).toMatchObject({ tier: "INFO", value: null, evidence: "" });
  });
  it("returns null for a non-object", () => {
    expect(summariseQc([])).toBeNull();
    expect(summariseQc(null)).toBeNull();
  });
});

describe("groupFindingsByTier", () => {
  it("orders FAIL, MAJOR, MINOR, INFO and drops empty tiers", () => {
    const f = (tier: string) => ({ code: "x", tier: tier as "INFO", hole: 1, value: null, threshold: null, evidence: "" });
    const g = groupFindingsByTier([f("INFO"), f("MINOR"), f("MAJOR"), f("INFO")]);
    expect(g.map((x) => [x.tier, x.items.length])).toEqual([["MAJOR", 1], ["MINOR", 1], ["INFO", 2]]);
  });
});

describe("isSimplePolygon", () => {
  const sq = (pts: number[][]): GeoJSON.Polygon => ({ type: "Polygon", coordinates: [[...pts, pts[0]]] });
  it("accepts a simple ring, rejects a bow-tie", () => {
    expect(isSimplePolygon(sq([[0, 0], [2, 0], [2, 2], [0, 2]]))).toBe(true);
    expect(isSimplePolygon(sq([[0, 0], [2, 2], [2, 0], [0, 2]]))).toBe(false);
  });
});

describe("fixture qc", () => {
  it("loads in the real shape", () => {
    const r = loadCourse(FIXTURE_ROOT, K1);
    expect(r.ok && r.payload.qc?.findings.some((f) => f.tier === "MAJOR" && f.evidence)).toBe(true);
  });
});
