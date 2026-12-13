// stages.ts — pure: pick the few fields the board needs out of timing.json, and build the stage strip.

import type { StageCell } from "./types";

export interface Timing {
  name: string | null;
  holes: number | null;
  stages: Record<string, { seconds: number | null; ranAt: string | null }>;
  skipped: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const holeCount = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 99 ? v : null);

/** SERVER-ONLY: the seed stage's long vendor id, used only to hide it in log text. Never part of `Timing`. */
export function timingVendorId(value: unknown): string | null {
  const seed = isObj(value) && isObj(value.info) && isObj(value.info.seed) ? value.info.seed : null;
  return seed && typeof seed.golfapiLongId === "string" && seed.golfapiLongId !== "" ? seed.golfapiLongId : null;
}

/** Pick ONLY info.seed.tags.name, info.seed.holes, stages.*.{seconds,ranAt} and the keys of `skipped`. */
export function parseTiming(value: unknown): Timing {
  const out: Timing = { name: null, holes: null, stages: {}, skipped: [] };
  if (!isObj(value)) return out;
  const seed = isObj(value.info) && isObj(value.info.seed) ? value.info.seed : null;
  const tags = seed && isObj(seed.tags) ? seed.tags : null;
  const name = tags && typeof tags.name === "string" ? tags.name : null;
  const stages: Timing["stages"] = {};
  if (isObj(value.stages)) {
    for (const [k, s] of Object.entries(value.stages)) {
      if (!isObj(s)) continue;
      stages[k] = { seconds: num(s.seconds), ranAt: typeof s.ranAt === "string" ? s.ranAt : null };
    }
  }
  return { name, holes: seed ? holeCount(seed.holes) : null, stages, skipped: isObj(value.skipped) ? Object.keys(value.skipped) : [] };
}

export interface StageCellsInput {
  stageOrder: string[];
  optionalStages: string[];
  stagesArg: string | null;
  defaultStages: string[];
  courseRunFlags: string[];
  timing: Timing | null;
  attemptStartedAt: string;
  /** A run again of this attempt started at this step: the steps before it keep their results (shown "kept"). */
  rerunFrom?: string | null;
  /** The attempt only retries the upload: no step runs, so every asked-for step keeps its earlier result ("kept") and none is "running". */
  uploadOnly?: boolean;
}

function askedFor(i: StageCellsInput): Set<string> {
  const named = i.stagesArg === null ? i.defaultStages : i.stagesArg.split(",").map((s) => s.trim()).filter(Boolean);
  const asked = new Set(named);
  for (const s of i.optionalStages) if (i.courseRunFlags.includes(`--${s}`)) asked.add(s);
  return asked;
}

/** True when the stage ended in this attempt (its `ranAt` is not before the attempt start). */
function doneThisAttempt(ranAt: string | null, startMs: number): boolean {
  if (ranAt === null) return false;
  const t = Date.parse(ranAt);
  return Number.isFinite(t) && Number.isFinite(startMs) && t >= startMs;
}

// NOTE: `timing.skipped` is not tied to an attempt (its value shape is unknown), so a skip recorded in an earlier
// attempt can still show as "skipped" in a later one.
/** The stage strip, in `stageOrder`: done, skipped, off, running (the first unfinished asked-for stage) or waiting. */
export function stageCells(i: StageCellsInput): StageCell[] {
  const asked = askedFor(i);
  const startMs = Date.parse(i.attemptStartedAt);
  const skipped = new Set(i.timing?.skipped ?? []);
  let runningTaken = false;
  const cut = i.rerunFrom ? i.stageOrder.indexOf(i.rerunFrom) : -1;
  return i.stageOrder.map((name, at): StageCell => {
    if ((at < cut || i.uploadOnly === true) && asked.has(name)) return { name, state: "kept", seconds: null };
    const t = i.timing?.stages[name];
    if (t && doneThisAttempt(t.ranAt, startMs)) return { name, state: "done", seconds: t.seconds };
    if (skipped.has(name)) return { name, state: "skipped", seconds: null };
    if (!asked.has(name)) return { name, state: "off", seconds: null };
    if (!runningTaken) {
      runningTaken = true;
      return { name, state: "running", seconds: null };
    }
    return { name, state: "waiting", seconds: null };
  });
}
