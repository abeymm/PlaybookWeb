import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { OG_IMAGE, OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from "./seo";

describe("share image", () => {
  it("declares the real pixel size of the file", () => {
    const png = readFileSync(path.resolve(__dirname, "../../public", OG_IMAGE.replace(/^\//, "")));
    // PNG header: width and height are big-endian 32-bit ints at bytes 16 and 20.
    expect(png.readUInt32BE(16)).toBe(OG_IMAGE_WIDTH);
    expect(png.readUInt32BE(20)).toBe(OG_IMAGE_HEIGHT);
    expect([OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT]).toEqual([1200, 630]);
  });
});
