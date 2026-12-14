import { describe, expect, it } from "vitest";
import { fitView } from "../run-graph-geometry";
import { svgFrameOf } from "./svg-frame";

describe("svgFrameOf", () => {
  const view = fitView({ minX: 0, minY: 0, maxX: 600, maxY: 300 });

  it("throws when neither width nor height is given", () => {
    expect(() => svgFrameOf(view, {})).toThrow(new Error("an SVG needs --width, --height or both"));
  });

  it("throws when the width is 0", () => {
    expect(() => svgFrameOf(view, { width: 0 })).toThrow(
      new Error("the SVG's width is a number of pixels above 0, and not 0"),
    );
  });

  it("throws when the width is Infinity", () => {
    expect(() => svgFrameOf(view, { width: Number.POSITIVE_INFINITY })).toThrow(
      new Error("the SVG's width is a number of pixels above 0, and not Infinity"),
    );
  });

  it("throws when the height is -3", () => {
    expect(() => svgFrameOf(view, { height: -3 })).toThrow(
      new Error("the SVG's height is a number of pixels above 0, and not -3"),
    );
  });

  it("throws when the height is 0 although the width is 800", () => {
    expect(() => svgFrameOf(view, { width: 800, height: 0 })).toThrow(
      new Error("the SVG's height is a number of pixels above 0, and not 0"),
    );
  });

  it("returns height 712 for width 1312, keeping the view's shape", () => {
    expect(svgFrameOf(view, { width: 1312 })).toEqual({ width: 1312, height: 712, viewBox: "-28 -28 656 356" });
  });

  it("returns width 1312 for height 712, keeping the view's shape", () => {
    expect(svgFrameOf(view, { height: 712 })).toEqual({ width: 1312, height: 712, viewBox: "-28 -28 656 356" });
  });

  it("returns both sides as given for width 800 and height 800", () => {
    expect(svgFrameOf(view, { width: 800, height: 800 })).toEqual({ width: 800, height: 800, viewBox: "-28 -28 656 356" });
  });
});
