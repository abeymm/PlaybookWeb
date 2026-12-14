import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveReviewRoot } from "../runRoot";
import { makeRun, tempRoot, runFileJson } from "@/lib/localflow/pipeline/__tests__/helpers";
import { resetPipelineCaches } from "@/lib/localflow/pipeline/server";

let runs: string;
const envOf = (over: Record<string, string | undefined> = {}) => ({ LOCAL_PIPELINE_RUNS_ROOT: runs, ...over });
const resolve = (run: string | null, over: Record<string, string | undefined> = {}) => resolveReviewRoot(envOf(over), run);

beforeEach(() => {
  resetPipelineCaches();
  runs = tempRoot();
});

describe("resolveReviewRoot with a run id", () => {
  it("503 with the pipeline error text when the runs root is unset", () => {
    const r = resolve("a", { LOCAL_PIPELINE_RUNS_ROOT: undefined });
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect(!r.ok && r.error).toContain("LOCAL_PIPELINE_RUNS_ROOT");
  });
  it("503 when the runs root is not absolute", () => {
    expect(resolve("a", { LOCAL_PIPELINE_RUNS_ROOT: "rel/path" })).toMatchObject({ ok: false, status: 503 });
  });
  it.each(["", "../x", "a/b/c", "/etc", "a..b", "a/../b", ".hidden"])("400 for the bad id %j", (id) => {
    expect(resolve(id)).toEqual({ ok: false, status: 400, error: "invalid run id" });
  });
  it("404 for a valid id that is not listed", () => {
    makeRun(runs, "real", { run: runFileJson() });
    expect(resolve("other")).toEqual({ ok: false, status: 404, error: "no such run" });
  });
  it("a listed one-part id gives the run folder", () => {
    const dir = makeRun(runs, "real", { run: runFileJson() });
    expect(resolve("real")).toEqual({ ok: true, root: dir });
  });
  it("a listed two-part id gives the run folder", () => {
    const dir = makeRun(runs, "grp/one", { run: runFileJson() });
    expect(resolve("grp/one")).toEqual({ ok: true, root: dir });
  });
  it("404 when the first id segment is a symlink", () => {
    const outside = tempRoot();
    makeRun(outside, "one", { run: runFileJson() });
    fs.symlinkSync(outside, path.join(runs, "grp"));
    expect(resolve("grp/one")).toEqual({ ok: false, status: 404, error: "no such run" });
  });
  it("404 when the run folder itself is a symlink (second segment, and one-part)", () => {
    const target = makeRun(tempRoot(), "t", { run: runFileJson() });
    fs.mkdirSync(path.join(runs, "grp"));
    fs.symlinkSync(target, path.join(runs, "grp", "one"));
    fs.symlinkSync(target, path.join(runs, "solo"));
    expect(resolve("grp/one")).toMatchObject({ ok: false, status: 404 });
    expect(resolve("solo")).toMatchObject({ ok: false, status: 404 });
  });
  it("404 when the state folder is a symlink", () => {
    const target = makeRun(tempRoot(), "t", { run: runFileJson() });
    fs.mkdirSync(path.join(runs, "r"));
    fs.symlinkSync(path.join(target, "state"), path.join(runs, "r", "state"));
    expect(resolve("r")).toEqual({ ok: false, status: 404, error: "no such run" });
  });
});

describe("resolveReviewRoot checks the folder again, uncached", () => {
  it("404 when a listed run folder is swapped for a symlink inside the list cache (one-part and two-part)", () => {
    const one = makeRun(runs, "solo", { run: runFileJson() });
    const two = makeRun(runs, "grp/one", { run: runFileJson() });
    expect(resolve("solo")).toMatchObject({ ok: true });
    expect(resolve("grp/one")).toMatchObject({ ok: true });
    const target = makeRun(tempRoot(), "t", { run: runFileJson() });
    const spare = tempRoot();
    fs.renameSync(one, path.join(spare, "a"));
    fs.symlinkSync(target, one);
    fs.renameSync(two, path.join(spare, "b"));
    fs.symlinkSync(target, two);
    expect(resolve("solo")).toEqual({ ok: false, status: 404, error: "no such run" });
    expect(resolve("grp/one")).toEqual({ ok: false, status: 404, error: "no such run" });
  });
  it("404 when a listed run loses its state folder inside the list cache", () => {
    const dir = makeRun(runs, "r", { run: runFileJson() });
    expect(resolve("r")).toMatchObject({ ok: true });
    fs.renameSync(path.join(dir, "state"), path.join(dir, "gone"));
    expect(resolve("r")).toMatchObject({ ok: false, status: 404 });
  });
});

describe("resolveReviewRoot without a run id", () => {
  it("uses LOCAL_REVIEW_RUN_ROOT", () => {
    const e = fs.mkdtempSync(path.join(os.tmpdir(), "review-env-"));
    expect(resolve(null, { LOCAL_REVIEW_RUN_ROOT: e })).toEqual({ ok: true, root: path.resolve(e) });
  });
  it("503 when it is unset, even if the runs root is set", () => {
    const r = resolve(null);
    expect(r).toMatchObject({ ok: false, status: 503 });
    expect(!r.ok && r.error).toContain("LOCAL_REVIEW_RUN_ROOT");
  });
  it("works when the runs root is unset", () => {
    const e = fs.mkdtempSync(path.join(os.tmpdir(), "review-env-"));
    expect(resolveReviewRoot({ LOCAL_REVIEW_RUN_ROOT: e }, null)).toEqual({ ok: true, root: path.resolve(e) });
  });
});
