import { describe, expect, it } from "vitest";
import { routeLines, routingBoundsOf, type Box } from "./grid-router";
import type { Point } from "./box";
import { borderOf, distanceBetween, lastPointOf } from "./routing.fixtures";

const cardA: Box = { left: 0, top: 0, right: 144, bottom: 48 };
const cardB: Box = { left: 240, top: 0, right: 384, bottom: 48 };
const cardC: Box = { left: 0, top: 96, right: 144, bottom: 144 };
const cardD: Box = { left: 0, top: 144, right: 144, bottom: 192 };
const cardE: Box = { left: 240, top: 144, right: 384, bottom: 192 };
const cardFarEast: Box = { left: 480, top: 0, right: 624, bottom: 48 };
const cardM: Box = { left: 0, top: 0, right: 144, bottom: 48 };
const cardX: Box = { left: 168, top: 144, right: 312, bottom: 192 };
const mainAndSideRequests = [{ key: "m-e", from: cardM, to: cardFarEast, main: true }, { key: "m-x", from: cardM, to: cardX }];
const cardNorth: Box = { left: 240, top: -144, right: 384, bottom: -96 };
const cardSouth: Box = { left: 240, top: 96, right: 384, bottom: 144 };
const cardTallBlocker: Box = { left: 240, top: -96, right: 384, bottom: 48 };

const zLineCards: Box[] = [
  { left: 0, top: 0, right: 144, bottom: 48 },
  { left: 0, top: 60, right: 144, bottom: 108 },
  { left: 0, top: 120, right: 144, bottom: 168 },
  { left: 480, top: -36, right: 624, bottom: 12 },
  { left: 480, top: 72, right: 624, bottom: 120 },
  { left: 480, top: 132, right: 624, bottom: 180 },
];

const cardTallWall: Box = { left: 240, top: 0, right: 384, bottom: 600 };

const cardW: Box = { left: 288, top: 0, right: 336, bottom: 72 };
const cardR: Box = { left: 288, top: 120, right: 336, bottom: 192 };
const cardP: Box = { left: 36, top: 72, right: 180, bottom: 120 };
const cardQ: Box = { left: 432, top: 72, right: 576, bottom: 120 };
const enclosure: Box[] = [
  { left: -48, top: -48, right: 336, bottom: 0 },
  { left: -48, top: 192, right: 336, bottom: 240 },
  { left: -48, top: 0, right: 0, bottom: 192 },
];

function runsThrough(points: readonly Point[], { left, top, right, bottom }: Box): boolean {
  const isInside = (fixed: number, low: number, high: number): boolean => low < fixed && fixed < high;
  const overlaps = (from: number, to: number, low: number, high: number): boolean => from < high && low < to;

  return segmentsOf(points).some(({ isHorizontal, fixed, from, to }) => (isHorizontal
    ? isInside(fixed, top, bottom) && overlaps(from, to, left, right)
    : isInside(fixed, left, right) && overlaps(from, to, top, bottom)));
}

function lowered({ left, top, right, bottom }: Box): Box {
  return { left, top: top + 600, right, bottom: bottom + 600 };
}

function swapAxes({ left, top, right, bottom }: Box): Box {
  return { left: top, top: left, right: bottom, bottom: right };
}

function firstTurnsOfZLines(cards: readonly Box[]): Point[] {
  const [cardP1, cardP2, , , cardQ1, cardQ2] = cards;
  const lines = routeLines(cards, [{ key: "p1-q1", from: cardP1, to: cardQ1 }, { key: "p2-q2", from: cardP2, to: cardQ2 }]);

  return lines.map(({ points }) => points[1]);
}

const cardForward: Box = { left: 12, top: -144, right: 156, bottom: -96 };
const cardWestOfGap: Box = { left: -240, top: 72, right: -96, bottom: 120 };
const cardEastOfGap: Box = { left: 240, top: 72, right: 384, bottom: 120 };

interface Segment { isHorizontal: boolean; fixed: number; from: number; to: number }

function closestParallelGap(first: readonly Point[], second: readonly Point[]): number {
  const gaps = segmentsOf(first).flatMap((one) => segmentsOf(second)
    .filter((other) => other.isHorizontal === one.isHorizontal && Math.min(one.to, other.to) > Math.max(one.from, other.from))
    .map((other) => Math.abs(one.fixed - other.fixed)));

  return Math.min(...gaps);
}

function totalCrossingsOf(lines: readonly { points: readonly Point[] }[]): number {
  return lines.reduce((total, { points }, index) => total + lines.slice(index + 1).reduce((sum, other) => sum + crossingsBetween(points, other.points), 0), 0);
}

function crossingsBetween(first: readonly Point[], second: readonly Point[]): number {
  const crosses = (horizontal: Segment, vertical: Segment): boolean => horizontal.from < vertical.fixed && vertical.fixed < horizontal.to
    && vertical.from < horizontal.fixed && horizontal.fixed < vertical.to;
  const secondSegments = segmentsOf(second);

  return segmentsOf(first).flatMap((one) => secondSegments
    .filter((other) => one.isHorizontal !== other.isHorizontal)
    .filter((other) => (one.isHorizontal ? crosses(one, other) : crosses(other, one)))).length;
}

function segmentsOf(points: readonly Point[]): Segment[] {
  return points.slice(1).map((point, index) => {
    const previous = points[index];
    const isHorizontal = previous.y === point.y;

    return isHorizontal
      ? { isHorizontal, fixed: point.y, from: Math.min(previous.x, point.x), to: Math.max(previous.x, point.x) }
      : { isHorizontal, fixed: point.x, from: Math.min(previous.y, point.y), to: Math.max(previous.y, point.y) };
  });
}

describe("routeLines", () => {
  it.each([
    { key: "a-b", from: cardA, to: cardB, fromName: "A", toName: "B", leave: "east", arrive: "west", points: [{ x: 144, y: 24 }, { x: 240, y: 24 }] },
    { key: "a-d", from: cardA, to: cardD, fromName: "A", toName: "D", leave: "south", arrive: "north", points: [{ x: 72, y: 48 }, { x: 72, y: 144 }] },
    { key: "d-a", from: cardD, to: cardA, fromName: "D", toName: "A", leave: "north", arrive: "south", points: [{ x: 72, y: 144 }, { x: 72, y: 48 }] },
    { key: "b-a", from: cardB, to: cardA, fromName: "B", toName: "A", leave: "west", arrive: "east", points: [{ x: 240, y: 24 }, { x: 144, y: 24 }] },
  ])("draws a straight line from $fromName's $leave border to $toName's $arrive border", ({ key, from, to, points }) => {
    const lines = routeLines([from, to], [{ key, from, to }]);

    expect(lines).toEqual([{ key, points }]);
  });

  it("draws a-b straight on row 60, the shared row clear of both cards' corners, when their middles differ", () => {
    const cardTall: Box = { left: 0, top: 0, right: 144, bottom: 72 };
    const cardLower: Box = { left: 240, top: 48, right: 384, bottom: 120 };

    const [{ points }] = routeLines([cardTall, cardLower], [{ key: "a-b", from: cardTall, to: cardLower }]);

    expect(points).toEqual([{ x: 144, y: 60 }, { x: 240, y: 60 }]);
  });

  it("draws an L from A's east border to E's north border with 1 turn when E is right of and below A", () => {
    const [{ points }] = routeLines([cardA, cardE], [{ key: "a-e", from: cardA, to: cardE }]);

    expect({ leaves: borderOf(cardA, points[0]), arrives: borderOf(cardE, points.at(-1)!), turns: points.length - 2 })
      .toEqual({ leaves: "east", arrives: "north", turns: 1 });
  });

  it("draws a-b under the tall blocker from A's south border to B's south border when it stands between them", () => {
    const [{ points }] = routeLines([cardA, cardFarEast, cardTallBlocker], [{ key: "a-b", from: cardA, to: cardFarEast }]);

    expect({ leaves: borderOf(cardA, points[0]), arrives: borderOf(cardFarEast, points.at(-1)!), crossesBlocker: runsThrough(points, cardTallBlocker) })
      .toEqual({ leaves: "south", arrives: "south", crossesBlocker: false });
  });

  it("refuses line a-t with 'has no route' when walls 12 px from T close it in on all sides", () => {
    const cardT: Box = { left: 240, top: 240, right: 384, bottom: 288 };
    const wallNorth: Box = { left: 180, top: 180, right: 444, bottom: 228 };
    const wallSouth: Box = { left: 180, top: 300, right: 444, bottom: 348 };
    const wallWest: Box = { left: 180, top: 192, right: 228, bottom: 336 };
    const wallEast: Box = { left: 396, top: 192, right: 444, bottom: 336 };

    expect(() => routeLines([cardA, cardT, wallNorth, wallSouth, wallWest, wallEast], [{ key: "a-t", from: cardA, to: cardT }]))
      .toThrow(new Error("Line a-t has no route from its source to its target"));
  });

  it.each([
    {
      border: "east",
      axis: "y" as const,
      first: { key: "a-p", to: { left: 480, top: -240, right: 624, bottom: -192 } },
      second: { key: "a-q", to: { left: 480, top: 240, right: 624, bottom: 288 } },
    },
    {
      border: "south",
      axis: "x" as const,
      first: { key: "a-l", to: { left: -240, top: 480, right: -96, bottom: 528 } },
      second: { key: "a-r", to: { left: 240, top: 480, right: 384, bottom: 528 } },
    },
  ])("keeps the $border ends of $first.key and $second.key 24 px apart, $first.key first, following where their targets lie", ({ border, axis, first, second }) => {
    const [firstLine, secondLine] = routeLines([cardA, first.to, second.to], [{ key: first.key, from: cardA, to: first.to }, { key: second.key, from: cardA, to: second.to }]);
    const [firstEnd, secondEnd] = [firstLine.points[0], secondLine.points[0]];

    expect({ borders: [borderOf(cardA, firstEnd), borderOf(cardA, secondEnd)], gap: Math.max(distanceBetween(firstEnd, secondEnd), 24), isOrdered: firstEnd[axis] < secondEnd[axis] })
      .toEqual({ borders: [border, border], gap: distanceBetween(firstEnd, secondEnd), isOrdered: true });
  });

  it("leaves n-m's arrival column at M's north border off m-s's departure column at M's south border, so they do not read as one line", () => {
    const cardN: Box = { left: 0, top: -240, right: 144, bottom: -192 };
    const cardM: Box = { left: 0, top: 0, right: 144, bottom: 48 };
    const cardS: Box = { left: 0, top: 240, right: 144, bottom: 288 };

    const [arriving, leaving] = routeLines([cardN, cardM, cardS], [{ key: "n-m", from: cardN, to: cardM }, { key: "m-s", from: cardM, to: cardS }]);
    const [arrivalEnd, departureEnd] = [arriving.points.at(-1)!, leaving.points[0]];

    expect({ sharesColumn: arrivalEnd.x === departureEnd.x }).toEqual({ sharesColumn: false });
  });

  it("keeps both main-line hops at y 24, the midpoint of M's west and east borders, when W-M-E sit on one row", () => {
    const cardW: Box = { left: -240, top: 0, right: -96, bottom: 48 };
    const cardM: Box = { left: 0, top: 0, right: 144, bottom: 48 };
    const cardEast: Box = { left: 240, top: 0, right: 384, bottom: 48 };

    const lines = routeLines([cardW, cardM, cardEast], [{ key: "w-m", from: cardW, to: cardM, main: true }, { key: "m-e", from: cardM, to: cardEast, main: true }]);

    expect(lines).toEqual([
      { key: "w-m", points: [{ x: -96, y: 24 }, { x: 0, y: 24 }] },
      { key: "m-e", points: [{ x: 144, y: 24 }, { x: 240, y: 24 }] },
    ]);
  });

  it("keeps main hop m-e's end on M 24 px or more from non-main m-x's end, so two lines never share a port", () => {
    const [mainHop, sideLine] = routeLines([cardM, cardFarEast, cardX], mainAndSideRequests);

    expect({ isSpaced: distanceBetween(mainHop.points[0], sideLine.points[0]) >= 24 }).toEqual({ isSpaced: true });
  });

  it("routes m-e and m-x as it does with the card objects when their ends are copies equal by value, M's east border shared by the main hop and the side line", () => {
    const copies = mainAndSideRequests.map(({ from, to, ...rest }) => ({ ...rest, from: { ...from }, to: { ...to } }));

    expect(routeLines([cardM, cardFarEast, cardX], copies)).toEqual(routeLines([cardM, cardFarEast, cardX], mainAndSideRequests));
  });

  it("keeps the verticals of p1-q1 and p2-q2 at least 24 px apart when both Z lines fit the one gap and overlap between y 84 and 96", () => {
    const verticalXs = firstTurnsOfZLines(zLineCards).map((turn) => turn.x);

    expect(Math.max(...verticalXs) - Math.min(...verticalXs)).toBeGreaterThanOrEqual(24);
  });

  it("keeps the horizontals of p1-q1 and p2-q2 at least 24 px apart when both Z lines fit the one gap and overlap between x 84 and 96", () => {
    const horizontalYs = firstTurnsOfZLines(zLineCards.map(swapAxes)).map((turn) => turn.y);

    expect(Math.max(...horizontalYs) - Math.min(...horizontalYs)).toBeGreaterThanOrEqual(24);
  });

  it("routes both f-a and a-f, 24 px apart where parallel, when F sits 96 px above A and the two lines run between the same cards", () => {
    const lines = routeLines([cardA, cardForward], [{ key: "f-a", from: cardForward, to: cardA }, { key: "a-f", from: cardA, to: cardForward }]);

    expect({ keys: lines.map(({ key }) => key), closestParallelGap: closestParallelGap(lines[0].points, lines[1].points) })
      .toEqual({ keys: ["f-a", "a-f"], closestParallelGap: 24 });
  });

  it("crosses a-d 0 times when w-e detours around A's north end, though the detour costs 4 turns against a straight run", () => {
    const lines = routeLines(
      [cardA, cardD, cardWestOfGap, cardEastOfGap],
      [{ key: "a-d", from: cardA, to: cardD }, { key: "w-e", from: cardWestOfGap, to: cardEastOfGap }],
    );

    expect(crossingsBetween(lines[0].points, lines[1].points)).toBe(0);
  });

  it("crosses w-r once, and never runs beside it, when p-q has no way out of the roofed frame but across it and Q's wall closes the tube", () => {
    const cardWall: Box = { left: 432, top: 0, right: 576, bottom: 192 };
    const tube: Box[] = [{ ...enclosure[0], right: 576 }, { ...enclosure[1], right: 576 }, enclosure[2]];

    const lines = routeLines([...tube, cardW, cardR, cardP, cardWall], [{ key: "w-r", from: cardW, to: cardR }, { key: "p-q", from: cardP, to: cardWall }]);

    expect({ crossings: crossingsBetween(lines[0].points, lines[1].points), isSpaced: closestParallelGap(lines[0].points, lines[1].points) >= 24 })
      .toEqual({ crossings: 1, isSpaced: true });
  });

  it("routes w-r around Q's east end, 0 crossings against p-q, when its straight run across the frame's gap would shut P in", () => {
    const cards = [...enclosure, cardW, cardR, cardP, cardQ];

    const lines = routeLines(cards, [{ key: "w-r", from: cardW, to: cardR }, { key: "p-q", from: cardP, to: cardQ }]);
    const [{ points: wrPoints }, { points: pqPoints }] = lines;

    expect({
      crossings: crossingsBetween(wrPoints, pqPoints),
      runsThroughCards: lines.some(({ points }) => cards.some((card) => runsThrough(points, card))),
      pqEndsAtX: [pqPoints[0].x, lastPointOf(pqPoints).x],
    }).toEqual({ crossings: 0, runsThroughCards: false, pqEndsAtX: [180, 432] });
  });

  it("crosses once in total when the first crossing pair is forced by a sealed tube and the second, 600 px lower, clears by rerouting w-r around Q", () => {
    const cardWall: Box = { left: 432, top: 0, right: 576, bottom: 192 };
    const tube: Box[] = [{ ...enclosure[0], right: 576 }, { ...enclosure[1], right: 576 }, enclosure[2]];
    const [lowerW, lowerR, lowerP, lowerQ] = [cardW, cardR, cardP, cardQ].map(lowered);
    const cards = [...tube, cardW, cardR, cardP, cardWall, ...enclosure.map(lowered), lowerW, lowerR, lowerP, lowerQ];

    const lines = routeLines(cards, [
      { key: "w-r", from: cardW, to: cardR }, { key: "p-q", from: cardP, to: cardWall },
      { key: "lower-w-r", from: lowerW, to: lowerR }, { key: "lower-p-q", from: lowerP, to: lowerQ },
    ]);

    expect({ crossings: totalCrossingsOf(lines) }).toEqual({ crossings: 1 });
  });

  it("keeps three a-b lines 24 px apart wherever parallel, all above the tall wall, when A and B lie either side of it", () => {
    const requests = ["a-b-1", "a-b-2", "a-b-3"].map((key) => ({ key, from: cardA, to: cardFarEast }));
    const lines = routeLines([cardA, cardFarEast, cardTallWall], requests);
    const gaps = [[0, 1], [0, 2], [1, 2]].map(([first, second]) => closestParallelGap(lines[first].points, lines[second].points));
    const lowestY = Math.max(...lines.flatMap(({ points }) => points.map((point) => point.y)));

    expect({ isSpaced: Math.min(...gaps) >= 24, lowestY }).toEqual({ isSpaced: true, lowestY: 0 });
  });

  it.each([
    { title: "main n-s", main: true },
    { title: "short n-s when neither is main", main: false },
  ])("draws $title straight, 24 px off a-f, and returns them in request order though a-f is listed first", ({ main }) => {
    const lines = routeLines(
      [cardA, cardFarEast, cardNorth, cardSouth],
      [{ key: "a-f", from: cardA, to: cardFarEast }, { key: "n-s", from: cardNorth, to: cardSouth, main }],
    );
    const [sideLine, straightLine] = lines;

    expect({
      keys: lines.map(({ key }) => key),
      straightPoints: straightLine.points.length,
      crossings: crossingsBetween(sideLine.points, straightLine.points),
      isSpaced: closestParallelGap(sideLine.points, straightLine.points) >= 24,
    }).toEqual({ keys: ["a-f", "n-s"], straightPoints: 2, crossings: 0, isSpaced: true });
  });

  it("keeps n-s out of the room above the l-r hop, with l-r still straight, when the gap between l and r is the only way for n-s", () => {
    const cardLeft: Box = { left: 0, top: -264, right: 144, bottom: 264 };
    const cardRight: Box = { left: 336, top: -264, right: 480, bottom: 264 };
    const cardAbove: Box = { left: 216, top: -240, right: 264, bottom: -144 };
    const cardBelow: Box = { left: 216, top: 144, right: 264, bottom: 240 };
    const closingWalls: Box[] = [
      { left: -72, top: -312, right: 552, bottom: -264 },
      { left: -72, top: 264, right: 552, bottom: 312 },
      { left: -72, top: -264, right: 0, bottom: 264 },
      { left: 480, top: -264, right: 552, bottom: 264 },
    ];
    const labelRoom: Box = { left: 211, top: -19, right: 269, bottom: -3 };
    const [hop, vertical] = routeLines(
      [cardLeft, cardRight, cardAbove, cardBelow, ...closingWalls],
      [{ key: "l-r", from: cardLeft, to: cardRight, main: true }, { key: "n-s", from: cardAbove, to: cardBelow }],
      [labelRoom],
    );

    expect({ hopPoints: hop.points.length, verticalRunsThroughRoom: runsThrough(vertical.points, labelRoom) })
      .toEqual({ hopPoints: 2, verticalRunsThroughRoom: false });
  });

  it.each([
    { key: "c-b", from: cardC, to: cardB, message: "Line c-b starts at a box that is not one of the cards" },
    { key: "a-c", from: cardA, to: cardC, message: "Line a-c ends at a box that is not one of the cards" },
  ])("refuses line $key with '$message'", ({ key, from, to, message }) => {
    expect(() => routeLines([cardA, cardB], [{ key, from, to }])).toThrow(new Error(message));
  });

  it("refuses line a-b with 'Line a-b has a card off the 12 px grid' when card A is 140 px wide", () => {
    const cardOffGrid: Box = { left: 0, top: 0, right: 140, bottom: 60 };

    expect(() => routeLines([cardOffGrid, cardB], [{ key: "a-b", from: cardOffGrid, to: cardB }]))
      .toThrow(new Error("Line a-b has a card off the 12 px grid"));
  });
});

describe("routingBoundsOf", () => {
  it("reaches 144 px past the cards' box on every side", () => {
    const cards = [cardA, cardFarEast];

    expect(routingBoundsOf(cards)).toEqual({ left: -144, top: -144, right: 768, bottom: 192 });
  });
});
