import { describe, it, expect } from "vitest";
import { aerialViews, cycleView, badgeLabel } from "../aerialYears";
import { miniReview } from "./helpers";
import type { ImageLayer } from "../types";

const corners: ImageLayer["corners"] = [[0, 1], [1, 1], [1, 0], [0, 0]];
const img = (year: number | null, file = "aerial.jpg"): ImageLayer => ({ file, corners, year });

function review(alts: ImageLayer[], cur: ImageLayer | null = img(2023)) {
  const r = miniReview();
  r.layers = { aerial: cur, hillshade: null, osm: null, aerialAlt: alts };
  return r;
}

describe("aerialViews", () => {
  it("current first, then each alt year, with layer names the route understands", () => {
    const v = aerialViews(review([img(2021, "aerial_2021.jpg"), img(2019, "aerial_2019.jpg")]));
    expect(v.map((x) => [x.layerName, x.year, x.isCurrent])).toEqual([["aerial", 2023, true], ["aerial_2021", 2021, false], ["aerial_2019", 2019, false]]);
  });
  it("is empty without a current aerial, and just the current one without alts", () => {
    expect(aerialViews(review([], null))).toEqual([]);
    expect(aerialViews(review([]))).toHaveLength(1);
  });
});

describe("cycleView", () => {
  it("wraps forward and backward", () => {
    expect(cycleView(0, 3, 1)).toBe(1);
    expect(cycleView(2, 3, 1)).toBe(0);
    expect(cycleView(0, 3, -1)).toBe(2);
    expect(cycleView(1, 3, -1)).toBe(0);
  });
  it("does nothing with one view or none", () => {
    expect(cycleView(0, 1, 1)).toBe(0);
    expect(cycleView(0, 0, -1)).toBe(0);
  });
});

describe("badgeLabel", () => {
  it("names the year and whether it is the current image", () => {
    expect(badgeLabel({ layerName: "aerial", year: 2023, isCurrent: true, layer: img(2023) })).toBe("2023 \u00b7 current");
    expect(badgeLabel({ layerName: "aerial_2021", year: 2021, isCurrent: false, layer: img(2021) })).toBe("2021");
    expect(badgeLabel({ layerName: "aerial", year: null, isCurrent: true, layer: img(null) })).toBe("year unknown \u00b7 current");
  });
});
