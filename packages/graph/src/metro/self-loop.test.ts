import { describe, expect, it } from "vitest";
import { routeLines, type Box } from "./grid-router";
import { isStrictlyInside, type Point } from "./box";
import { labelSpotOf } from "./line-labels";
import { borderOf, distanceBetween, lastPointOf } from "./routing.fixtures";

function reachOutside(points: readonly Point[], { left, top, right, bottom }: Box): number {
  return Math.max(...points.map((point) => Math.max(left - point.x, point.x - right, top - point.y, point.y - bottom)));
}

const cardWide: Box = { left: 0, top: 0, right: 144, bottom: 72 };

function pixelsOf(points: readonly Point[]): Point[] {
  return points.slice(1).flatMap((point, index) => {
    const previous = points[index];
    const steps = Math.max(Math.abs(point.x - previous.x), Math.abs(point.y - previous.y));

    return Array.from({ length: steps + 1 }, (unused, step) => ({
      x: previous.x + Math.sign(point.x - previous.x) * step,
      y: previous.y + Math.sign(point.y - previous.y) * step,
    }));
  });
}

describe("routeLines self loops", () => {
  it("loops a-a out of one border and back into it, ends 24 px or more apart and 24 px or more out, when the line starts and ends at card A", () => {
    const [{ points }] = routeLines([cardWide], [{ key: "a-a", from: cardWide, to: cardWide }]);

    expect({
      sameBorder: borderOf(cardWide, points[0]) === borderOf(cardWide, lastPointOf(points)),
      isEndsApart: distanceBetween(points[0], lastPointOf(points)) >= 24,
      isFarStretchOut: reachOutside(points, cardWide) >= 24,
      turns: points.length - 2,
    }).toEqual({ sameBorder: true, isEndsApart: true, isFarStretchOut: true, turns: 2 });
  });

  it("loops a-a off A's east border, leaving a 109 x 16 label room beside the far stretch, when the 96 px gap to B is too narrow for it", () => {
    const cardRight: Box = { left: 240, top: 0, right: 384, bottom: 72 };
    const labelSize = { width: 109, height: 16 };

    const [{ points }] = routeLines([cardWide, cardRight], [{ key: "a-a", from: cardWide, to: cardWide, labelSize }]);

    expect({
      isOffEast: borderOf(cardWide, points[0]) !== "east",
      isLabelFitting: labelSpotOf({ points, size: labelSize, lines: [], blockers: [cardWide, cardRight] }) !== undefined,
    }).toEqual({ isOffEast: true, isLabelFitting: true });
  });

  it("keeps the a-a loop out of a room across its far stretch, clear of both far corners, when the room stands 24 px off A's east border", () => {
    const roomAcrossStretch: Box = { left: 164, top: 18, right: 172, bottom: 30 };

    const [{ points }] = routeLines([cardWide], [{ key: "a-a", from: cardWide, to: cardWide }], [roomAcrossStretch]);

    expect({
      pointsInsideRoom: pixelsOf(points).filter((pixel) => isStrictlyInside(roomAcrossStretch, pixel)),
    }).toEqual({ pointsInsideRoom: [] });
  });

  it("centres the a-a loop on A's east border, at y 24 and 48 around the middle y 36, when A stands free", () => {
    const [{ points }] = routeLines([cardWide], [{ key: "a-a", from: cardWide, to: cardWide }]);

    expect({ points }).toEqual({
      points: [
        { x: 144, y: 24 },
        { x: 168, y: 24 },
        { x: 168, y: 48 },
        { x: 144, y: 48 },
      ],
    });
  });

  it("still loops a-a out of and back into one border when its 400 x 16 label fits beside no loop, hemmed in by tall cards 96 px off A's east and west borders", () => {
    const cardEast: Box = { left: 240, top: -300, right: 384, bottom: 372 };
    const cardWest: Box = { left: -240, top: -300, right: -96, bottom: 372 };
    const labelSize = { width: 400, height: 16 };

    const [{ points }] = routeLines([cardWide, cardEast, cardWest], [{ key: "a-a", from: cardWide, to: cardWide, labelSize }]);

    expect({
      isLabelFitting: labelSpotOf({ points, size: labelSize, lines: [], blockers: [cardWide, cardEast, cardWest] }) !== undefined,
      sameBorder: borderOf(cardWide, points[0]) === borderOf(cardWide, lastPointOf(points)),
      isEndsApart: distanceBetween(points[0], lastPointOf(points)) >= 24,
      turns: points.length - 2,
    }).toEqual({ isLabelFitting: false, sameBorder: true, isEndsApart: true, turns: 2 });
  });

  it("refuses a-a with Line a-a has no free loop on its card when rooms close every 24 to 48 px loop on all four borders of A", () => {
    const roomsAroundCard: Box[] = [
      { left: -48, top: -48, right: 192, bottom: -4 },
      { left: -48, top: 76, right: 192, bottom: 120 },
      { left: -48, top: -4, right: -4, bottom: 76 },
      { left: 148, top: -4, right: 192, bottom: 76 },
    ];

    expect(() => routeLines([cardWide], [{ key: "a-a", from: cardWide, to: cardWide }], roomsAroundCard)).toThrow(new Error("Line a-a has no free loop on its card"));
  });
});
