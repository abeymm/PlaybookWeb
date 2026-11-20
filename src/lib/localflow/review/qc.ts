// qc.ts — pure reader for the pipeline's qc.json (guard findings). Client-safe.

import type { QcFinding, QcSummary, QcTier } from "./types";

const TIERS: readonly QcTier[] = ["FAIL", "MAJOR", "MINOR", "INFO"];
const MAX_FINDINGS = 500;

function threshold(v: unknown): number | [number, number] | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && Number.isFinite(x))) return [v[0], v[1]];
  return null;
}

/** Real shape: findings[{code, tier, hole?, value?, threshold?, evidence}]. Missing fields become null / "". */
export function summariseQc(value: unknown): QcSummary | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const list = Array.isArray(o.findings) ? o.findings : [];
  const findings: QcFinding[] = list.slice(0, MAX_FINDINGS).map((f) => {
    const x = (typeof f === "object" && f !== null ? f : {}) as Record<string, unknown>;
    return {
      code: typeof x.code === "string" ? x.code : null,
      tier: TIERS.includes(x.tier as QcTier) ? (x.tier as QcTier) : "INFO",
      hole: typeof x.hole === "number" && Number.isInteger(x.hole) ? x.hole : null,
      value: typeof x.value === "number" && Number.isFinite(x.value) ? x.value : null,
      threshold: threshold(x.threshold),
      evidence: typeof x.evidence === "string" ? x.evidence : "",
    };
  });
  return { verdict: typeof o.verdict === "string" ? o.verdict : null, findingCount: list.length, findings };
}

/** Tier groups in display order (FAIL, MAJOR, MINOR, INFO); empty tiers are left out. */
export function groupFindingsByTier(findings: QcFinding[]): Array<{ tier: QcTier; items: QcFinding[] }> {
  return TIERS.map((tier) => ({ tier, items: findings.filter((f) => f.tier === tier) })).filter((g) => g.items.length > 0);
}
