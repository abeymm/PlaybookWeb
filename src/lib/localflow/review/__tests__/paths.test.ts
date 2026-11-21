import { describe, it, expect } from "vitest";
import path from "node:path";
import { getReviewRoot, runDir, reviewJsonPath, overridePath, overridePrevPath, layerFile, contentTypeFor } from "../paths";
import { K1, miniReview } from "./helpers";

const ROOT = "/data/batch";

describe("getReviewRoot", () => {
  it("needs an absolute path and has no default", () => {
    expect(getReviewRoot({})).toEqual({ ok: false, error: expect.stringContaining("LOCAL_REVIEW_RUN_ROOT") });
    expect(getReviewRoot({ LOCAL_REVIEW_RUN_ROOT: "relative/x" }).ok).toBe(false);
    expect(getReviewRoot({ LOCAL_REVIEW_RUN_ROOT: "/data/batch/" })).toEqual({ ok: true, root: "/data/batch" });
  });
});

describe("path resolution", () => {
  it("builds the contract paths", () => {
    expect(runDir(ROOT, K1)).toBe(`${ROOT}/runs/${K1}`);
    expect(reviewJsonPath(ROOT, K1)).toBe(`${ROOT}/runs/${K1}/review/review.json`);
    expect(overridePath(ROOT, K1)).toBe(`${ROOT}/overrides/${K1}.json`);
    expect(overridePrevPath(ROOT, K1)).toBe(`${ROOT}/overrides/${K1}.prev.json`);
  });
  it("rejects bad keys and path escape", () => {
    for (const bad of ["", "..", "../x", "a/b", `${K1}/../..`, "x\0y", "UPPER-CASE", "overrides"]) {
      expect(() => runDir(ROOT, bad), bad).toThrow();
      expect(() => overridePath(ROOT, bad), bad).toThrow();
    }
  });
  it("never resolves outside the root", () => {
    expect(path.relative(ROOT, overridePath(ROOT, K1)).startsWith("..")).toBe(false);
  });
});

describe("layerFile", () => {
  const review = miniReview();
  review.layers = {
    aerial: { file: "aerial.jpg", corners: [[0, 1], [1, 1], [1, 0], [0, 0]], year: null },
    hillshade: null,
    osm: { file: "osm.geojson" },
    aerialAlt: [{ file: "aerial_2021.jpg", corners: [[0, 1], [1, 1], [1, 0], [0, 0]], year: 2021 }],
  };
  it("serves only files named in layers, with a content type", () => {
    expect(layerFile(ROOT, K1, review, "aerial")).toEqual({ path: `${ROOT}/runs/${K1}/review/aerial.jpg`, contentType: "image/jpeg" });
    expect(layerFile(ROOT, K1, review, "osm")?.contentType).toBe("application/geo+json");
  });
  it("serves aerial_<year> only when the pack lists that year", () => {
    expect(layerFile(ROOT, K1, review, "aerial_2021")).toEqual({ path: `${ROOT}/runs/${K1}/review/aerial_2021.jpg`, contentType: "image/jpeg" });
    for (const bad of ["aerial_2019", "aerial_", "aerial_2021.jpg", "aerial_20210", "aerial_../x", "Aerial_2021", "aerial_ 2021"]) {
      expect(layerFile(ROOT, K1, review, bad), bad).toBeNull();
    }
  });
  it("refuses a null layer, an unknown name, or a file that escapes", () => {
    expect(layerFile(ROOT, K1, review, "hillshade")).toBeNull();
    expect(layerFile(ROOT, K1, review, "review.json")).toBeNull();
    expect(layerFile(ROOT, K1, review, "../qc")).toBeNull();
    const evil = { ...review, layers: { ...review.layers, aerial: { ...review.layers.aerial!, file: "../../../etc/passwd" } } };
    expect(layerFile(ROOT, K1, evil, "aerial")).toBeNull();
  });
});

describe("contentTypeFor", () => {
  it("maps known extensions, null otherwise", () => {
    expect(contentTypeFor("a.PNG")).toBe("image/png");
    expect(contentTypeFor("a.jpeg")).toBe("image/jpeg");
    expect(contentTypeFor("a.webp")).toBe("image/webp");
    expect(contentTypeFor("a.json")).toBe("application/geo+json");
    expect(contentTypeFor("a.exe")).toBeNull();
  });
});
