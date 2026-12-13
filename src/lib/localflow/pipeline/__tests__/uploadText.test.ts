import { describe, it, expect } from "vitest";
import { parsePlanLine, toPlanResponse } from "../plan";
import { planSummary, uploadLines } from "../planText";
import { driverRefusalText, FETCH_ONLY_REASON, rerunUploadLine } from "../rerunText";
import { MISSING_REASON } from "../archive";
import { folderGone, runUploadSentence } from "../archiveText";
import { newRunUploadLines, resumeConfirmLines, REMOVE_LABEL, REMOVE_WARNING, UPLOAD_LABEL, UPLOAD_NOT_SET_UP } from "../newRunText";
import type { PlanResponse } from "../types";

const SHA = "a".repeat(64);
const line = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({ plan: 1, worklistSha256: SHA, rows: 1, inScope: 1, done: 0, skipped: 0, beyondLimit: 0, toRun: [], ...over }) + "\n";
const driverUpload = (o: unknown): string => line({ upload: o });

describe("parsePlanLine: the driver's upload object", () => {
  it("keeps only doneNotUploaded", () => {
    const p = parsePlanLine(driverUpload({ on: true, removeLocal: true, dryRun: false, doneNotUploaded: 3, secret: "x" }));
    expect(p?.doneNotUploaded).toBe(3);
    expect(JSON.stringify(p)).not.toContain("secret");
  });
  it.each([[{ on: true, doneNotUploaded: -1 }], [{ on: true, doneNotUploaded: "3" }], [{ on: true, doneNotUploaded: 1.5 }], [{ on: true }], [[1]], ["x"], [null]])(
    "a malformed object is dropped: %j", (o) => {
      const p = parsePlanLine(driverUpload(o));
      expect(p).not.toBeNull();
      expect(p?.doneNotUploaded).toBeUndefined();
    });
  it("no object: nothing", () => expect(parsePlanLine(line())?.doneNotUploaded).toBeUndefined());
});

describe("toPlanResponse: upload", () => {
  const p = (extra: Record<string, unknown>) => parsePlanLine(line(extra)) as NonNullable<ReturnType<typeof parsePlanLine>>;
  it("upload on: the choice comes from the recorded start, the count from the driver", () => {
    const r = toPlanResponse("r", "t", p({ upload: { doneNotUploaded: 4 } }), [], new Set(), { on: true, removeLocal: true });
    expect(r.upload).toEqual({ on: true, removeLocal: true, doneNotUploaded: 4 });
  });
  it("upload on, no object from the driver: count 0", () => {
    expect(toPlanResponse("r", "t", p({}), [], new Set(), { on: true, removeLocal: false }).upload).toEqual({ on: true, removeLocal: false, doneNotUploaded: 0 });
  });
  it("upload off: no upload field, even when the driver sent one", () => {
    expect(toPlanResponse("r", "t", p({ upload: { doneNotUploaded: 4 } }), [], new Set(), { on: false, removeLocal: false })).not.toHaveProperty("upload");
    expect(toPlanResponse("r", "t", p({}), [], new Set())).not.toHaveProperty("upload");
  });
});

describe("the words", () => {
  const plan = (upload?: PlanResponse["upload"]): PlanResponse => ({
    run: "r", sha: SHA, startedAt: "t", rows: 10, inScope: 10, done: 4, skipped: 0, beyondLimit: 0, toRun: 6, shown: [], counts: { fresh: 3, failedBefore: 2, cutOff: 1 }, ...(upload ? { upload } : {}),
  });
  it("start plan lines", () => {
    expect(uploadLines(undefined)).toEqual([]);
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 0 })).toEqual(["Upload: on."]);
    expect(uploadLines({ on: true, removeLocal: true, doneNotUploaded: 0 })).toEqual(["Upload: on. Local files are removed after a checked upload."]);
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 3 })).toEqual(["Upload: on.", "3 finished courses were not uploaded. This start will not upload them."]);
    expect(uploadLines({ on: true, removeLocal: false, doneNotUploaded: 1 })).toEqual(["Upload: on.", "1 finished course was not uploaded. This start will not upload it."]);
  });
  it("the summary carries them last", () => {
    expect(planSummary(plan({ on: true, removeLocal: false, doneNotUploaded: 2 })).slice(-2)).toEqual(["Upload: on.", "2 finished courses were not uploaded. This start will not upload them."]);
    expect(planSummary(plan())).toHaveLength(3);
  });
  it("new run lines", () => {
    expect(newRunUploadLines({ on: false, removeLocal: false })).toEqual([]);
    expect(newRunUploadLines(undefined)).toEqual([]);
    expect(newRunUploadLines({ on: true, removeLocal: false })).toEqual(["Upload: on."]);
    expect(newRunUploadLines({ on: true, removeLocal: true })).toEqual(["Upload: on. Local files are removed after a checked upload."]);
  });
  it("the new run form words", () => {
    expect(UPLOAD_LABEL).toBe("Upload each finished course to the private archive, and check every file");
    expect(REMOVE_LABEL).toBe("Then remove the course's local files. Courses that need review stay on this Mac.");
    expect(REMOVE_WARNING).toBe("A removed course cannot be opened on the map or run again until it is brought back. Bringing a course back is not built yet.");
    expect(UPLOAD_NOT_SET_UP).toBe("Upload is not set up on this console.");
  });
  it("the run's own upload sentence (header and resume confirm)", () => {
    expect(runUploadSentence(undefined)).toBeNull();
    expect(runUploadSentence({ on: false, removeLocal: false })).toBeNull();
    expect(runUploadSentence({ on: true, removeLocal: false })).toBe("This run uploads each finished course.");
    expect(runUploadSentence({ on: true, removeLocal: true })).toBe("This run uploads each finished course and then removes its local files.");
  });
  it("the resume confirm: nothing for a run without upload (one click), the sentence for upload, plus the warning when files are removed", () => {
    expect(resumeConfirmLines(undefined)).toEqual([]);
    expect(resumeConfirmLines({ on: false, removeLocal: false })).toEqual([]);
    expect(resumeConfirmLines({ on: true, removeLocal: false })).toEqual(["This run uploads each finished course."]);
    expect(resumeConfirmLines({ on: true, removeLocal: true })).toEqual([
      "This run uploads each finished course and then removes its local files.",
      "A removed course cannot be opened on the map or run again until it is brought back. Bringing a course back is not built yet.",
    ]);
  });
  it("run again line", () => {
    expect(rerunUploadLine(undefined)).toBeNull();
    expect(rerunUploadLine({ on: true, removeLocal: false, doneNotUploaded: 0 })).toBe("This run uploads: the course is uploaded again when it finishes.");
    expect(rerunUploadLine({ on: true, removeLocal: true, doneNotUploaded: 0 })).toBe(
      "This run uploads: the course is uploaded again when it finishes. Its local files are then removed unless it needs review.");
  });
  it("folderGone", () => {
    expect(folderGone(undefined)).toBe(false);
    expect(folderGone({ local: "present" })).toBe(false);
    expect(folderGone({ local: "removed" })).toBe(true);
    expect(folderGone({ local: "missing" })).toBe(true);
  });
});

describe("the driver's refusal for course files that are not on this machine", () => {
  const REAL = (tail = "") => `batch_us refused: the local files of 2 course(s) are not on this machine (removed after upload, or never built): ${tail}`;
  it("maps the real line to the fixed sentence and shows no key or suffix", () => {
    const out = driverRefusalText(`${REAL("11111111-1111-4111-8111-111111111111, 22222222-2222-4222-8222-222222222222")}\n`, true);
    expect(out).toBe(MISSING_REASON);
    expect(out).not.toContain("1111");
    expect(driverRefusalText(`noise\n${REAL("a")}\n`, false)).toBe(MISSING_REASON);
    expect(driverRefusalText("batch_us refused: the local files of 1 course(s) are not on this machine\n", false)).toBe(MISSING_REASON);
  });
  it("the old invented text is not matched, and other refusals keep their meaning", () => {
    expect(driverRefusalText("run again refused: the local files of 2 course(s) are not on this machine\n", false)).toBeNull();
    expect(driverRefusalText("batch_us refused: something else\n", true)).not.toBe(MISSING_REASON);
    expect(driverRefusalText("batch_us refused: the local files of\n", false)).not.toBe(MISSING_REASON);
  });
});

describe("the driver's refusal for a fetch-only pass with upload", () => {
  const LINE = "batch_us refused: --push-root is not possible with a fetch-only pass (--stages seed): no course is finished by it";
  it("maps the line to one plain sentence, whatever follows the fixed start", () => {
    expect(driverRefusalText(`${LINE}\n`, true)).toBe(FETCH_ONLY_REASON);
    expect(driverRefusalText(`noise\n${LINE}\n`, false)).toBe(FETCH_ONLY_REASON);
    expect(driverRefusalText("batch_us refused: --push-root is not possible with a fetch-only pass\n", false)).toBe(FETCH_ONLY_REASON);
    expect(FETCH_ONLY_REASON).not.toContain("seed");
  });
  it("other lines are not matched", () => {
    expect(driverRefusalText("run again refused: --push-root is not possible with a fetch-only pass\n", false)).toBeNull();
    expect(driverRefusalText("batch_us refused: --push-root is not possible with something\n", false)).not.toBe(FETCH_ONLY_REASON);
  });
});
