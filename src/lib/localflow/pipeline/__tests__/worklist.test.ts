import { describe, it, expect } from "vitest";
import { parseWorklist } from "../worklist";
import { K1, K2, V1, V2 } from "./helpers";

describe("parseWorklist", () => {
  it("is header driven", () => {
    const m = parseWorklist(`golfapi_id,key,class,shard,state,region\n${V1},${K1},a,0,AZ,west\n${V2},${K2},a,1,,west\n`);
    expect(m.get(K1)).toEqual({ state: "AZ", vendorId: V1, class: "a" });
    expect(m.get(K2)).toEqual({ state: null, vendorId: V2, class: "a" });
  });
  it("tolerates missing columns and column order", () => {
    expect(parseWorklist(`key,state\n${K1},TX\n`).get(K1)).toEqual({ state: "TX", vendorId: null, class: null });
    expect(parseWorklist(`state,golfapi_id,key\nTX,${V1},${K1}`).get(K1)).toEqual({ state: "TX", vendorId: V1, class: null });
  });
  it("returns an empty map without a key column or on junk", () => {
    expect(parseWorklist("golfapi_id,state\nA,B\n").size).toBe(0);
    expect(parseWorklist("").size).toBe(0);
  });
  it("skips rows without a key", () => {
    expect(parseWorklist(`key,state\n,TX\n${K1},NV\n`).size).toBe(1);
  });
});
