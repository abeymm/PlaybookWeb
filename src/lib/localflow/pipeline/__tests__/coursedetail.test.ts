import { describe, it, expect } from "vitest";
import { attemptRows, attemptStartOf, buildCourseDetail, pickQc, writtenBeforeAttempt, type CourseFacts } from "../coursedetail";
import { MISSING_REASON, REMOVED_REASON } from "../archiveText";
import { parseRunFile } from "../runfile";
import { parseTiming } from "../stages";
import type { LedgerRow } from "../ledger";
import { K1, K2, K3, V1, LONG1, T0, T1, T2, runFileJson, timingJson } from "./helpers";

const NOW = Date.parse("2026-12-10T23:30:00+00:00");
const T3 = "2026-12-10T23:25:00.000000+00:00";
const hide = (t: string): string | null => t.split(V1).join("<id hidden>");

const row = (over: Partial<LedgerRow> = {}): LedgerRow => ({
  key: K1, attempt: 1, started: T1, ended: T2, seconds: 600, status: "ok", failureClass: null, ...over,
});
const run = (over: Record<string, unknown> = {}) => parseRunFile(runFileJson({ toRun: [K1, K2], ...over }));
const marker = (over: Record<string, unknown> = {}) => ({ key: K1, attempt: 1, started: T1, pid: 1, driverPid: 2, ...over });

function facts(over: Partial<CourseFacts> = {}): CourseFacts {
  return {
    runId: "grp/a", live: true, run: run(), key: K1, name: "Some Golf Links", state: "NV", marker: null, driverAlive: true,
    rows: [], timing: null, holeFiles: [], qc: null, hasLog: false, merge: null, final: null, now: NOW, redact: hide, resumable: true, ...over,
  };
}
const ms = (t: string): number => Date.parse(t);

describe("attemptStartOf and writtenBeforeAttempt", () => {
  it("the running marker's start wins, else the newest ledger row that has a start", () => {
    expect(attemptStartOf(marker({ started: T2 }), [row({ started: T0 })])).toBe(T2);
    expect(attemptStartOf(null, [row({ started: T0 }), row({ started: T1 })])).toBe(T1);
    expect(attemptStartOf(null, [row({ started: T0 }), row({ started: null })])).toBe(T0);
    expect(attemptStartOf(null, [])).toBeNull();
  });
  it("uses the hole 'done' rule: a file is older only when written before the start; unknown start is never older", () => {
    expect(writtenBeforeAttempt(ms(T1) - 1, T1)).toBe(true);
    expect(writtenBeforeAttempt(ms(T1), T1)).toBe(false);
    expect(writtenBeforeAttempt(ms(T1) + 1, T1)).toBe(false);
    expect(writtenBeforeAttempt(0, null)).toBe(false);
    expect(writtenBeforeAttempt(0, "not a time")).toBe(false);
  });
  it("buildCourseDetail passes the final facts through", () => {
    const final = { writtenAt: T1, stale: true, counts: { green: 2 }, unowned: 1, cleanup: null };
    expect(buildCourseDetail(facts({ final })).final).toEqual(final);
    expect(buildCourseDetail(facts()).final).toBeNull();
  });
  it("buildCourseDetail passes the merge facts through", () => {
    const merge = { writtenAt: T1, stale: true, counts: { green: { raw: 2, merged: 1 } } };
    expect(buildCourseDetail(facts({ merge })).merge).toEqual(merge);
    expect(buildCourseDetail(facts()).merge).toBeNull();
  });
});

describe("attemptRows", () => {
  it("newest first, with thisStart and redacted failureClass", () => {
    const rows = [
      row({ attempt: 1, started: T0, ended: T0, status: "failed", failureClass: `boom ${V1}` }),
      row({ attempt: 2, started: T1, ended: T2, status: "ok" }),
    ];
    const out = attemptRows(rows, { startedAt: T1, redact: hide });
    expect(out.map((r) => r.attempt)).toEqual([2, 1]);
    expect(out.map((r) => r.thisStart)).toEqual([true, false]);
    expect(out[1]).toMatchObject({ status: "failed", failureClass: "boom <id hidden>", startedAt: T0, endedAt: T0, seconds: 600 });
  });
  it("lists rows in reverse file order, whatever their times; an unknown status becomes other", () => {
    const rows = [row({ attempt: 1, ended: T2, status: "ok" }), row({ attempt: 3, ended: T0 }), row({ attempt: 2, ended: null, status: "not a token" })];
    expect(attemptRows(rows, { startedAt: T1, redact: hide }).map((r) => [r.attempt, r.status])).toEqual([[2, "other"], [3, "ok"], [1, "ok"]]);
  });
  it("failureClass: a plain token is sent as is, other text is redacted, withheld text is null", () => {
    const rows = [
      row({ attempt: 1, failureClass: "interrupted" }), row({ attempt: 2, failureClass: `api 987654 ${V1}` }), row({ attempt: 3, failureClass: "api 987654 failed" }),
    ];
    const never = (): string | null => null;
    expect(attemptRows(rows, { startedAt: T1, redact: never }).map((r) => r.failureClass)).toEqual([null, null, "interrupted"]);
    expect(attemptRows(rows, { startedAt: T1, redact: hide }).map((r) => r.failureClass)).toEqual(["api 987654 failed", "api 987654 <id hidden>", "interrupted"]);
  });
  it("thisStart is false without a start time", () => {
    expect(attemptRows([row()], { startedAt: null, redact: hide })[0].thisStart).toBe(false);
  });
});

describe("buildCourseDetail lanes", () => {
  it("current: marker wins, runningSince and attempt from the marker", () => {
    const d = buildCourseDetail(facts({ marker: marker({ attempt: 2 }), rows: [row({ attempt: 1, status: "failed" })] }));
    expect(d).toMatchObject({ lane: "current", stalled: false, attempt: 2, runningSince: T1, key: K1, name: "Some Golf Links", state: "NV" });
    expect(d.run).toEqual({ id: "grp/a", live: true, hasRunFile: true, resumable: true, reviewLinkable: false });
    expect(d.generatedAt).toBe(new Date(NOW).toISOString());
  });
  it("stalled: marker present and driver not alive", () => {
    const d = buildCourseDetail(facts({ marker: marker(), driverAlive: false, live: false }));
    expect(d).toMatchObject({ lane: "current", stalled: true });
  });
  it("pending: in toRun with no row from this start", () => {
    const d = buildCourseDetail(facts({ rows: [row({ started: T0, ended: T0, status: "failed" })] }));
    expect(d).toMatchObject({ lane: "pending", stalled: false, attempt: 1, runningSince: null });
    expect(d.attempts).toHaveLength(1);
  });
  it("pending with no rows has attempt null", () => {
    expect(buildCourseDetail(facts())).toMatchObject({ lane: "pending", attempt: null, attempts: [] });
  });
  it("completed ok", () => {
    expect(buildCourseDetail(facts({ rows: [row()] }))).toMatchObject({ lane: "completed", attempt: 1 });
  });
  it("completed failed with several attempts, newest first", () => {
    const rows = [
      row({ attempt: 1, started: T1, ended: T1, status: "failed", failureClass: "timeout" }),
      row({ attempt: 2, started: T1, ended: T2, status: "failed", failureClass: `oops ${V1}` }),
    ];
    const d = buildCourseDetail(facts({ rows }));
    expect(d).toMatchObject({ lane: "completed", attempt: 2 });
    expect(d.attempts.map((a) => a.attempt)).toEqual([2, 1]);
    expect(d.attempts[0].failureClass).toBe("oops <id hidden>");
  });
  it("a row with no end written last is listed first and gives the header attempt", () => {
    const rows = [row({ attempt: 1, ended: T2 }), row({ attempt: 2, ended: null, status: "failed" })];
    const d = buildCourseDetail(facts({ rows }));
    expect(d.attempts.map((a) => a.attempt)).toEqual([2, 1]);
    expect(d).toMatchObject({ lane: "completed", attempt: 2 });
  });
  it("a skip row written last gives attempt null and is listed first", () => {
    const rows = [row({ attempt: 1 }), row({ attempt: 0, started: null, ended: null, seconds: null, status: "skipped", failureClass: "no data" })];
    const d = buildCourseDetail(facts({ rows }));
    expect(d.attempts.map((a) => a.attempt)).toEqual([0, 1]);
    expect(d.attempt).toBeNull();
  });
  it("skipped entry without a row is completed", () => {
    const r = run({ toRun: [K2], skipped: [{ key: K1, reason: "no data" }] });
    expect(buildCourseDetail(facts({ run: r }))).toMatchObject({ lane: "completed", attempt: null, attempts: [] });
  });
  it("unknown: no record but files exist", () => {
    const r = run({ toRun: [K2] });
    expect(buildCourseDetail(facts({ run: r }))).toMatchObject({ lane: "unknown", attempt: null });
  });
  it("without a run file nothing is pending: rows give completed, none gives unknown", () => {
    expect(buildCourseDetail(facts({ run: null, rows: [row()] }))).toMatchObject({ lane: "completed", run: { hasRunFile: false } });
    expect(buildCourseDetail(facts({ run: null }))).toMatchObject({ lane: "unknown", stages: [] });
  });
});

describe("buildCourseDetail stages", () => {
  const timing = parseTiming(timingJson(K1, { seed: T2, generate: T2 }));
  it("a finished course never shows a running cell", () => {
    const d = buildCourseDetail(facts({ rows: [row({ started: T1, ended: T3 })], timing }));
    expect(d.stages.map((s) => s.state)).not.toContain("running");
    expect(d.stages.find((s) => s.name === "seed")).toMatchObject({ state: "done", seconds: 3.5 });
    expect(d.stages.find((s) => s.name === "osmfill")?.state).toBe("waiting");
  });
  it("a running course shows its running cell", () => {
    const d = buildCourseDetail(facts({ marker: marker(), timing }));
    expect(d.stages.find((s) => s.name === "osmfill")?.state).toBe("running");
  });
  it("a stalled course shows no running cell", () => {
    const d = buildCourseDetail(facts({ marker: marker(), timing, driverAlive: false }));
    expect(d.stages.map((s) => s.state)).not.toContain("running");
  });
  it("an unknown course counts every recorded stage as done", () => {
    const d = buildCourseDetail(facts({ run: run({ toRun: [K2] }), timing }));
    expect(d.stages.find((s) => s.name === "generate")?.state).toBe("done");
  });
  it("a finished course without timing has no strip", () => {
    expect(buildCourseDetail(facts({ rows: [row()] })).stages).toEqual([]);
  });
});

describe("buildCourseDetail holes", () => {
  const files = [
    { name: "01.json", mtimeMs: ms(T0) },
    { name: "02.json", mtimeMs: ms(T2) },
    { name: "03.json", mtimeMs: ms(T3) },
    { name: "notes.txt", mtimeMs: ms(T3) },
  ];
  const timing = parseTiming(timingJson(K1, { seed: T0 }));
  it("splits at the running attempt's start", () => {
    const d = buildCourseDetail(facts({ marker: marker({ started: T1 }), holeFiles: files, timing }));
    expect(d.holes).toEqual({ expected: 18, done: [2, 3], kept: [1], lastHole: 3, lastKeptHole: 1 });
  });
  it("splits at the newest row's start when not running", () => {
    const d = buildCourseDetail(facts({ rows: [row({ started: T2, ended: T3 })], holeFiles: files }));
    expect(d.holes).toMatchObject({ expected: null, done: [2, 3], kept: [1] });
  });
  it("with no known attempt start every hole is kept", () => {
    const d = buildCourseDetail(facts({ run: run({ toRun: [K2] }), holeFiles: files }));
    expect(d.holes).toEqual({ expected: null, done: [], kept: [1, 2, 3], lastHole: null, lastKeptHole: 3 });
  });
  it("splits at the newest row in the board's order that has a start", () => {
    const rows = [row({ started: T2, ended: T3 }), row({ attempt: 0, started: null, ended: null, status: "skipped" })];
    const d = buildCourseDetail(facts({ rows, holeFiles: files }));
    expect(d.holes).toMatchObject({ done: [2, 3], kept: [1] });
  });
  it("a lone row with no start time keeps every hole too", () => {
    const d = buildCourseDetail(facts({ rows: [row({ started: null })], holeFiles: files }));
    expect(d.holes.done).toEqual([]);
  });
});

describe("pickQc", () => {
  const ok = (extra: Record<string, unknown> = {}) => ({
    verdict: "ACCEPT-minor", counts: { perTier: { FAIL: 0, MINOR: 1, INFO: 24, BAD: "x", WORSE: Number.NaN } },
    findings: [{ code: "A", tier: "INFO", hole: 5, evidence: "e" }], ...extra,
  });
  it("picks verdict, finite perTier, findings", () => {
    expect(pickQc(ok(), hide)).toEqual({
      verdict: "ACCEPT-minor", perTier: { FAIL: 0, MINOR: 1, INFO: 24 }, findingsTotal: 1,
      findings: [{ tier: "INFO", code: "A", hole: 5, evidence: "e" }],
    });
  });
  it("holes: numeric string, null, absent, out of range and junk become the right value", () => {
    const findings = ["7", null, undefined, 0, 100, 2.5, "x", -1].map((hole, i) => ({ code: `C${i}`, tier: "INFO", hole, evidence: "e" }));
    const out = pickQc(ok({ findings }), hide);
    expect(out?.findings.map((f) => f.hole)).toEqual([7, null, null, null, null, null, null, null]);
  });
  it("skips junk findings but counts only the kept ones", () => {
    const findings = [null, 5, "x", [], { tier: "INFO" }, { code: "A" }, { code: "B", tier: "MAJOR", evidence: 4 }];
    const out = pickQc(ok({ findings }), hide);
    expect(out?.findings).toEqual([{ tier: "MAJOR", code: "B", hole: null, evidence: null }]);
    expect(out?.findingsTotal).toBe(1);
  });
  it("sorts FAIL, MAJOR, MINOR, INFO, other tiers, then by hole with null last", () => {
    const f = (tier: string, hole: number | null, code = "C") => ({ code, tier, hole, evidence: "" });
    const findings = [f("INFO", 1), f("ODD", 1), f("MINOR", null), f("MINOR", 3), f("FAIL", 9), f("MAJOR", 2), f("MINOR", 2)];
    const out = pickQc(ok({ findings }), hide);
    expect(out?.findings.map((x) => `${x.tier}${x.hole ?? "-"}`)).toEqual(["FAIL9", "MAJOR2", "MINOR2", "MINOR3", "MINOR-", "INFO1", "ODD1"]);
  });
  it("caps at 200 and reports the total before the cap", () => {
    const findings = Array.from({ length: 250 }, (_, i) => ({ code: `C${i}`, tier: "INFO", hole: (i % 18) + 1, evidence: "" }));
    const out = pickQc(ok({ findings }), hide);
    expect(out?.findings).toHaveLength(200);
    expect(out?.findingsTotal).toBe(250);
  });
  it("redacts evidence, or sends null when redact withholds", () => {
    const findings = [{ code: "A", tier: "INFO", evidence: `x ${V1} y` }];
    expect(pickQc(ok({ findings }), hide)?.findings[0].evidence).toBe("x <id hidden> y");
    expect(pickQc(ok({ findings }), () => null)?.findings[0].evidence).toBeNull();
  });
  it("verdict, tier, code and per-tier keys must be plain tokens", () => {
    const findings = [
      { code: "TEE_CARD_MISMATCH", tier: "MAJOR", hole: 1, evidence: "e" },
      { code: "id 123456", tier: "INFO", hole: 2, evidence: "e" },
      { code: "B", tier: "tier 123456", hole: 3, evidence: "e" },
    ];
    const out = pickQc({ verdict: "REJECT id 123456", counts: { perTier: { FAIL: 1, "k 123456": 2, "98765": 3 } }, findings }, hide);
    expect(out?.verdict).toBeNull();
    expect(out?.perTier).toEqual({ FAIL: 1 });
    expect(out?.findings.map((f) => [f.tier, f.code])).toEqual([["MAJOR", "TEE_CARD_MISMATCH"], ["INFO", "other"], ["other", "B"]]);
  });
  it("caps evidence at 300 characters after redaction, with an ellipsis only when cut", () => {
    const findings = [{ code: "A", tier: "INFO", evidence: "x".repeat(400) }, { code: "B", tier: "INFO", evidence: "y".repeat(300) }];
    const out = pickQc(ok({ findings }), hide);
    expect(out?.findings[0].evidence).toBe("x".repeat(300) + "…");
    expect(out?.findings[1].evidence).toBe("y".repeat(300));
  });
  it("a verdict that is not a string is null; missing counts give an empty perTier", () => {
    const out = pickQc({ verdict: 3, findings: [] }, hide);
    expect(out).toEqual({ verdict: null, perTier: {}, findings: [], findingsTotal: 0 });
  });
  it("wrong shapes give null", () => {
    for (const v of [null, undefined, 5, "x", [], {}, { findings: "no" }]) expect(pickQc(v, hide), JSON.stringify(v)).toBeNull();
  });
});

describe("no vendor id in a detail built from fixtures that carry ids", () => {
  const OTHER = "FAKE-VENDOR-2";
  const wipe = (t: string): string | null => t.split(V1).join("<id hidden>").split(OTHER).join("<id hidden>").split(LONG1).join("<id hidden>");
  it("is absent from the whole response", () => {
    const timing = parseTiming(timingJson(K1, { seed: T2 }));
    const qc = pickQc({
      verdict: "REJECT 123456", counts: { perTier: { "FAIL 424242": 1, FAIL: 1 } },
      findings: [
        { code: "A", tier: "INFO", hole: 1, evidence: `id ${V1} and ${LONG1} and other ${OTHER}` },
        { code: "code 777777", tier: "tier 888888", hole: 2, evidence: "e" },
      ],
    }, wipe);
    const d = buildCourseDetail(facts({
      rows: [row({ failureClass: `bad ${V1} ${OTHER}`, status: "st 555555" })], timing, qc, redact: wipe,
    }));
    const text = JSON.stringify(d);
    for (const id of [V1, OTHER, LONG1, "FAKE-", "123456", "424242", "777777", "888888", "555555"]) expect(text, id).not.toContain(id);
    expect(K3).toBeTruthy();
  });
});

describe("interrupted attempts and resumable", () => {
  it("marks a cut-off attempt, keeps the raw status and failure class", () => {
    const rows = attemptRows([row({ status: "failed", failureClass: "interrupted" }), row({ attempt: 2, status: "failed", failureClass: "timeout" })], { startedAt: T1, redact: hide });
    expect(rows.map((r) => r.interrupted)).toEqual([false, true]);
    expect(rows[1]).toMatchObject({ status: "failed", failureClass: "interrupted" });
  });
  it("copies resumable into run", () => {
    expect(buildCourseDetail(facts({ resumable: false })).run).toEqual({ id: "grp/a", live: true, hasRunFile: true, resumable: false, reviewLinkable: false });
    expect(buildCourseDetail(facts()).run.resumable).toBe(true);
  });
});

describe("buildCourseDetail: stage strip of a run again", () => {
  const order = { stageOrder: ["seed", "generate", "osmfill", "trees", "eval"], stagesArg: "seed,generate,osmfill,trees,eval" };
  const cells = (f: Partial<CourseFacts>) => buildCourseDetail(facts(f)).stages.map((c) => `${c.name}:${c.state}`);
  const timing = parseTiming(timingJson(K1, { trees: T2 }));
  it("a finished attempt whose ledger row has rerunFrom shows earlier steps as kept", () => {
    const r = run(order);
    expect(cells({ run: r, driverAlive: false, live: false, timing, rows: [row({ rerunFrom: "trees" })] })).toEqual(["seed:kept", "generate:kept", "osmfill:kept", "trees:done", "eval:waiting"]);
  });
  it("a running attempt has no row yet: the run file's rerun applies to a course it names", () => {
    const r = run({ ...order, rerun: { from: "trees", keys: [K1] } });
    expect(cells({ run: r, marker: marker(), timing: null })).toEqual(["seed:kept", "generate:kept", "osmfill:kept", "trees:running", "eval:waiting"]);
    const other = run({ ...order, rerun: { from: "trees", keys: [K2] } });
    expect(cells({ run: other, marker: marker(), timing: null })[0]).toBe("seed:running");
  });
  it("a plain attempt is unchanged", () => {
    expect(cells({ run: run(order), driverAlive: false, live: false, timing, rows: [row()] })[0]).toBe("seed:waiting");
  });
  it("the attempts list carries rerunFrom only for such a row", () => {
    const a = buildCourseDetail(facts({ rows: [row({ attempt: 1 }), row({ attempt: 2, rerunFrom: "trees" })] })).attempts;
    expect(a[0].rerunFrom).toBe("trees");
    expect(Object.keys(a[1])).not.toContain("rerunFrom");
  });
});

describe("buildCourseDetail archive facts", () => {
  const archive = (over: Record<string, unknown> = {}) => ({
    upload: "uploaded", local: "removed", keptForReview: false, removalAsked: true, removalIncomplete: false,
    files: 4, bytes: 40, storageClass: "DEEP_ARCHIVE", pushedAt: T2, extra: "must not be copied", ...over,
  }) as unknown as NonNullable<CourseFacts["archive"]>;
  it("a response without archive facts has neither block", () => {
    const d = buildCourseDetail(facts({ rows: [row()] }));
    expect(Object.keys(d)).not.toContain("archive");
    expect(Object.keys(d)).not.toContain("summary");
  });
  it("copies only the archive fields and passes the summary through", () => {
    const d = buildCourseDetail(facts({ rows: [row()], archive: archive(), summary: null }));
    expect(d.archive).toEqual({ upload: "uploaded", local: "removed", keptForReview: false, removalAsked: true, removalIncomplete: false, files: 4, bytes: 40, storageClass: "DEEP_ARCHIVE", pushedAt: T2 });
    expect(d.summary).toBeNull();
  });
  it("run again is empty with a reason when the folder is removed or missing, even if steps were offered", () => {
    const base = { rows: [row()], rerunStages: ["osmfill"], driverAlive: false, live: false };
    expect(buildCourseDetail(facts({ ...base, archive: archive() })).rerun).toEqual({ stages: [], reason: REMOVED_REASON });
    expect(buildCourseDetail(facts({ ...base, archive: archive({ local: "missing" }) })).rerun).toEqual({ stages: [], reason: MISSING_REASON });
    expect(buildCourseDetail(facts({ ...base, archive: archive({ local: "present" }) })).rerun).toEqual({ stages: ["osmfill"] });
  });
  it("a course with a result but no folder gets the reason, not an offer", () => {
    const base = { rerunStages: ["osmfill"], driverAlive: false, live: false };
    const gone = { stages: [], reason: MISSING_REASON };
    expect(buildCourseDetail(facts({ ...base, rows: [row({ status: "failed", failureClass: "boom" })], folderExists: false })).rerun).toEqual(gone);
    expect(buildCourseDetail(facts({ ...base, rows: [row()], folderExists: false })).rerun).toEqual(gone);
    expect(buildCourseDetail(facts({ ...base, rows: [row()], folderExists: true })).rerun).toEqual({ stages: ["osmfill"] });
    expect(buildCourseDetail(facts({ ...base, rows: [row()] })).rerun).toEqual({ stages: ["osmfill"] });
    expect(buildCourseDetail(facts({ ...base, rows: [], folderExists: false })).rerun).toBeNull(); // never ran: pending, no reason
  });
});
