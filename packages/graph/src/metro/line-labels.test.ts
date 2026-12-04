import { describe, expect, it } from "vitest";
import type { Box, Point } from "./box";
import { labelSpotOf } from "./line-labels";

const LABEL_SIZE = { width: 60, height: 16 };

function lonelySpotOf(line: Point[], blockers: Box[] = [], otherLines: Point[][] = []) {
  return labelSpotOf({ points: line, size: LABEL_SIZE, lines: [line, ...otherLines], blockers });
}

function flatSpotOf(blockers: Box[] = []) {
  return labelSpotOf({ points: [{ x: 0, y: 0 }, { x: 0, y: 48 }], size: { width: 100, height: 16 }, lines: [], blockers });
}

describe("labelSpotOf", () => {
  it("puts the label above a horizontal line, centred, 3 px clear and not upright", () => {
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 200, y: 0 }]);

    expect(spot).toEqual({ box: { left: 70, top: -19, right: 130, bottom: -3 }, upright: false });
  });

  it("puts an upright label east of a vertical line, centred, 3 px clear", () => {
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 0, y: 200 }]);

    expect(spot).toEqual({ box: { left: 3, top: 70, right: 19, bottom: 130 }, upright: true });
  });

  it("puts the label above the longest of three stretches, centred on it", () => {
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 0, y: 40 }, { x: 300, y: 40 }, { x: 300, y: 100 }]);

    expect(spot).toEqual({ box: { left: 120, top: 21, right: 180, bottom: 37 }, upright: false });
  });

  it("puts the label below a horizontal line, centred, when a card sits above it", () => {
    const card = { left: 60, top: -40, right: 140, bottom: -10 };
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 200, y: 0 }], [card]);

    expect(spot).toEqual({ box: { left: 70, top: 3, right: 130, bottom: 19 }, upright: false });
  });

  it("slides the label along the line to the first spot above or below no line runs through", () => {
    const crossingLine = [{ x: 100, y: -50 }, { x: 100, y: 50 }];
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 200, y: 0 }], [], [crossingLine]);

    expect(spot).toEqual({ box: { left: 106, top: -19, right: 166, bottom: -3 }, upright: false });
  });

  it("puts an upright label west of a vertical line, centred, when a card sits east of it", () => {
    const card = { left: 3, top: 60, right: 40, bottom: 140 };
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 0, y: 200 }], [card]);

    expect(spot).toEqual({ box: { left: -19, top: 70, right: -3, bottom: 130 }, upright: true });
  });

  it("puts the label east of the next longest stretch when every spot beside the longest is blocked", () => {
    const band = { left: -10, top: 98, right: 310, bottom: 142 };
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 0, y: 120 }, { x: 300, y: 120 }], [band]);

    expect(spot).toEqual({ box: { left: 3, top: 30, right: 19, bottom: 90 }, upright: true });
  });

  it("puts flat text east of a vertical stretch, centred, when it is shorter than the label but taller than the text", () => {
    const spot = flatSpotOf();

    expect(spot).toEqual({ box: { left: 3, top: 16, right: 103, bottom: 32 }, upright: false });
  });

  it("puts flat text west of a vertical stretch, centred, when a card blocks the east side", () => {
    const card = { left: 3, top: 0, right: 140, bottom: 48 };
    const spot = flatSpotOf([card]);

    expect(spot).toEqual({ box: { left: -103, top: 16, right: -3, bottom: 32 }, upright: false });
  });

  it("returns undefined when the only stretch is shorter than the label", () => {
    const spot = lonelySpotOf([{ x: 0, y: 0 }, { x: 20, y: 0 }]);

    expect(spot).toBeUndefined();
  });
});
