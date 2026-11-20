import { describe, it, expect } from "vitest";
import { buildOutlinesFC, itemBbox, vendorPointList, candidateColor, CANDIDATE_COLORS } from "../mapdata";
import { miniReview, poly } from "./helpers";

const green = () => ({ ...miniReview().items[0], vendorPoints: { greenCentre: [-100, 40] as [number, number], teeFront: [-100.01, 39.99] as [number, number] } });

describe("buildOutlinesFC", () => {
  it("draws every candidate in its own colour, the highlighted one thick and filled", () => {
    const fc = buildOutlinesFC({ item: green(), highlightId: "model", redraw: null, osm: null });
    expect(fc.features).toHaveLength(2);
    const [a, b] = fc.features.map((f) => f.properties!);
    expect(a).toMatchObject({ color: CANDIDATE_COLORS[0], width: 4, dash: 0, fillOpacity: 0.25 });
    expect(b).toMatchObject({ color: CANDIDATE_COLORS[1], width: 2, dash: 1 });
  });
  it("adds a redraw and the OSM outline when given", () => {
    const osm: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [
      { type: "Feature", properties: {}, geometry: poly() },
      { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [0, 0] } },
    ] };
    const fc = buildOutlinesFC({ item: green(), highlightId: null, redraw: poly(-99), osm });
    expect(fc.features).toHaveLength(4); // osm polygon, 2 candidates, redraw (the point is skipped)
    expect(fc.features[0].properties).toMatchObject({ dash: 1, fillOpacity: 0 });
    expect(fc.features[3].properties).toMatchObject({ color: "#ffffff", width: 4 });
  });
  it("cycles colours past the palette", () => {
    expect(candidateColor(CANDIDATE_COLORS.length)).toBe(CANDIDATE_COLORS[0]);
  });
});

describe("itemBbox", () => {
  it("green item: candidates + green points only (tight)", () => {
    const bb = itemBbox(green(), [[-101, 38], [-99, 41]])!;
    expect(bb[0][0]).toBeGreaterThan(-100.01);
    expect(bb[1][1]).toBeLessThan(41);
  });
  it("flag item without candidates: all points + the hole bbox", () => {
    const item = { ...miniReview().items[1], vendorPoints: { greenCentre: [-100, 40] as [number, number] } };
    expect(itemBbox(item, [[-101, 38], [-99, 41]])).toEqual([[-101, 38], [-99, 41]]);
  });
  it("is null when there is nothing to frame", () => {
    expect(itemBbox(miniReview().items[1], null)).toBeNull();
  });
});

describe("vendorPointList", () => {
  it("labels points with a colour", () => {
    expect(vendorPointList(green())).toEqual([
      { label: "greenCentre", lng: -100, lat: 40, color: "#ffffff" },
      { label: "teeFront", lng: -100.01, lat: 39.99, color: "#ffe066" },
    ]);
  });
});
