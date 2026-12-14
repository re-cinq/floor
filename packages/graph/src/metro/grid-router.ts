// Draws each line of the metro map on a 12 px grid: routeFirstPass routes the lines one after another, and its withFewerCrossings step routes again any line that crosses another when that leaves fewer crossings (see line-crossings.ts); routeLines runs both.

// Only the cards and the bounds are walls: the bounds are the cards' box grown by 144 px on every side.

// A line meets each card at the border grid point that suits it best (see ports.ts), routed past the earlier lines (see grid-search.ts); two ends opposite each other on one card never read as one line.

import { enforce } from "../enforce.js";
import { boundsOf, centreLeft, centreTop, grow, sameBox, type Box, type Point } from "./box.js";
import { coveredCellsOf, GRID, gridOf, type Grid, isOnGrid, isVertical, opposite, stateKey } from "./grid-cell.js";
import { borderPortsOf, CLEARANCE, offMiddleCost, stubCellsOf, type Port } from "./ports.js";
import { withFewerCrossings } from "./line-crossings.js";
import { crossingKeysOf, tracksOf } from "./line-tracks.js";
import type { LabelSize } from "./line-labels.js";
import { loopOn, type LoopLabel } from "./self-loop.js";
import { searchGrid, type Route, type SearchState, type Terrain } from "./grid-search.js";

export type { Box } from "./box.js";
/** One line to draw, from one card to another. */
export interface LineRequest { key: string; from: Box; to: Box;
  /** A hop of the line's main path, which reads straight through its stations. */
  main?: boolean;
  /** The size of the line's label, which a self line leaves room for beside its far stretch. */
  labelSize?: LabelSize }
/** A drawn line as the points it passes through. */
export interface RoutedLine { key: string; points: Point[] }

const ROUTING_MARGIN = 144;

/** The first pass of the routing: the lines in the order of the requests, and the second pass that routes crossing lines again. */
export interface FirstPass {
  readonly lines: RoutedLine[];
  readonly withFewerCrossings: () => RoutedLine[];
}

/** The lines drawn as points, each routed around the cards, the rooms (boxes no line passes through, with no clearance) and the lines before it, in the order of the requests. */
export function routeLines(cards: readonly Box[], requests: readonly LineRequest[], rooms: readonly Box[] = []): RoutedLine[] {
  return routeFirstPass(cards, requests, rooms).withFewerCrossings();
}

/** The lines routed once, main hops first, each past the lines before it; the second pass is left to the caller, which pays for it only where it matters. */
export function routeFirstPass(cards: readonly Box[], requests: readonly LineRequest[], rooms: readonly Box[] = []): FirstPass {
  const terrain = emptyTerrain(cards, rooms);
  const lines = requestedLines(cards, requests);
  const mainFirst = lines.map((line, index) => ({ ...line, index })).sort(routingOrder);
  const drawn = drawnOf(terrain.grid, []);

  mainFirst.forEach((request) => addLine(terrain.grid, drawn, routeAmong(terrain, drawn, request, cards)));

  const routed = drawn.lines;
  const reroute = (others: IndexedLine[], index: number): IndexedLine => routeAmong(terrain, drawnOf(terrain.grid, others), { ...lines[index], index }, cards);

  return {
    lines: inRequestOrder(routed),
    withFewerCrossings: () => inRequestOrder(withFewerCrossings(terrain.grid, routed, reroute)),
  };
}

/** The lines as points, in the order of the requests. */
function inRequestOrder(lines: readonly IndexedLine[]): RoutedLine[] {
  return [...lines].sort((left, right) => left.index - right.index).map(({ key, points }) => ({ key, points }));
}

/** A request with its place in the request order. */
type IndexedRequest = LineRequest & { index: number };

/** The lines drawn so far with the tracks they take and the cells they cross, which grow with each line added. */
interface Drawn { lines: IndexedLine[]; takenTracks: Set<number>; crossedCells: Set<number> }

/** The lines as drawn, with the tracks they take and the cells they cross. */
function drawnOf(grid: Grid, lines: IndexedLine[]): Drawn {
  const drawn = { lines: [], takenTracks: new Set<number>(), crossedCells: new Set<number>() };

  lines.forEach((line) => addLine(grid, drawn, line));

  return drawn;
}

/** The line added to the drawn lines, its tracks and its crossed cells with them. */
function addLine(grid: Grid, { lines, takenTracks, crossedCells }: Drawn, line: IndexedLine): void {
  lines.push(line);
  tracksOf(line.points, grid).forEach((track) => takenTracks.add(track));
  crossingKeysOf(line.points, grid).forEach((cell) => crossedCells.add(cell));
}

/** The line routed past the lines already drawn and the boxes they keep for their labels. */
function routeAmong(roomy: Terrain, drawn: Drawn, request: IndexedRequest, cards: readonly Box[]): IndexedLine {
  const labelBoxes = drawn.lines.flatMap(({ labelBox }) => labelBox ?? []);
  const terrain = { ...roomy, rooms: [...roomy.rooms, ...labelBoxes], takenTracks: drawn.takenTracks };

  return request.from === request.to ? routeSelfLine(terrain, request, { blockers: [...cards, ...labelBoxes], lines: drawn.lines.map(({ points }) => points) }) : routeBetweenCards(terrain, request, drawn);
}

/** The line from one card to another, past the lines already drawn. */
function routeBetweenCards(terrain: Terrain, { key, from, to, index, main }: IndexedRequest, { lines, crossedCells }: Drawn): IndexedLine {
  const doneEnds = lines.flatMap(({ ends }) => ends);
  const sources = borderPortsOf(from).filter((port) => !readsAsOneLine(port, { card: from, main }, doneEnds));
  const targets = borderPortsOf(to).filter((port) => !readsAsOneLine(port, { card: to, main }, doneEnds));
  const route = checked(key, bestRoute({ ...terrain, crossedCells }, sources, targets, { from, to }));

  return { key, points: route.points, index, ends: [{ card: from, port: sources[route.start], main }, { card: to, port: targets[route.goal], main }] };
}

/** The self line as a loop on its card, beside its label when the request has a label size and there is room for both, and without the label's room otherwise. */
function routeSelfLine(terrain: Terrain, { key, from: card, index, main, labelSize }: IndexedRequest, keepOff: Omit<LoopLabel, "size">): IndexedLine {
  const loop = (labelSize && loopOn(card, terrain, { ...keepOff, size: labelSize })) || loopOn(card, terrain);
  enforce(loop, `Line ${key} has no free loop on its card`);

  return { key, points: loop.points, index, ends: loop.ports.map((port) => ({ card, port, main })), labelBox: loop.labelBox };
}

/** The terrain of the cards with room for the lines and the rooms as they are, and no line drawn yet. */
function emptyTerrain(cards: readonly Box[], rooms: readonly Box[]): Terrain {
  const zones = cards.map((card) => grow(card, CLEARANCE));
  const grid = gridOf(routingBoundsOf(cards));

  return { zoneCells: coveredCellsOf(grid, zones), rooms, grid, stubCells: new Set(), takenTracks: new Set(), crossedCells: new Set() };
}

/** The cards' box grown by ROUTING_MARGIN on every side, where lines may run. */
export function routingBoundsOf(cards: readonly Box[]): Box {
  return grow(boundsOf(cards), ROUTING_MARGIN);
}

/** The requests with their boxes swapped for the cards, each card on the grid. */
function requestedLines(cards: readonly Box[], requests: readonly LineRequest[]): LineRequest[] {
  const lines = requests.map((request) => ({
    ...request,
    from: cardMatching(cards, request.from, `Line ${request.key} starts at a box that is not one of the cards`),
    to: cardMatching(cards, request.to, `Line ${request.key} ends at a box that is not one of the cards`),
  }));
  lines.forEach(({ key, from, to }) => enforce(isOnGrid(from) && isOnGrid(to), `Line ${key} has a card off the ${GRID} px grid`));

  return lines;
}

/** Main lines first, then the shortest by the distance between their cards' centres; ties keep the request order. */
function routingOrder(left: LineRequest, right: LineRequest): number {
  return Number(Boolean(right.main)) - Number(Boolean(left.main)) || centreDistance(left) - centreDistance(right);
}

/** The Manhattan distance between the centres of a line's two cards. */
function centreDistance({ from, to }: LineRequest): number {
  return Math.abs(centreLeft(from) - centreLeft(to)) + Math.abs(centreTop(from) - centreTop(to));
}

/** A line end already drawn: its card, its port and whether its line is a main hop. */
interface RoutedEnd { card: Box; port: Port; main?: boolean }

/** A routed line remembering its place in the request order, where its two ends sit and, for a loop, the box kept for its label. */
type IndexedLine = RoutedLine & { index: number; ends: RoutedEnd[]; labelBox?: Box };

/** Whether meeting the card at the port would sit in line with a drawn end on the card's opposite border, which reads as one line through the card, unless both lines are main hops. */
function readsAsOneLine(port: Port, { card, main }: Pick<RoutedEnd, "card" | "main">, drawnEnds: readonly RoutedEnd[]): boolean {
  const alongAxis: "x" | "y" = isVertical(port.outward) ? "x" : "y";
  const column = port.point[alongAxis];

  return drawnEnds.some(({ card: drawnCard, port: { outward, point }, main: isDrawnMain }) => drawnCard === card && outward === opposite(port.outward) && point[alongAxis] === column && !(isDrawnMain && main));
}

/** The route, once it is known to exist. */
function checked(key: string, route: Route | undefined): Route {
  enforce(route, `Line ${key} has no route from its source to its target`);

  return route;
}

/** The cheapest route that leaves one of the source ports and arrives at one of the target ports. */
function bestRoute(terrain: Terrain, sources: readonly Port[], targets: readonly Port[], { from, to }: Pick<LineRequest, "from" | "to">): Route | undefined {
  return searchGrid({
    terrain: { ...terrain, stubCells: new Set([...sources, ...targets].flatMap((port) => stubCellsOf(terrain.grid, port))) },
    starts: sources.map((source, index) => startAt(source, index, { from, to })),
    goals: new Map(targets.map((target, index) => [stateKey(terrain.grid, target.point, opposite(target.outward)), index])),
    goalCosts: targets.map((target) => offMiddleCost(target, to)),
  });
}

/** Where a line leaving the port begins, one unit dearer when its first leg runs against the longer offset, and dearer the further the port lies from its border's middle. */
function startAt(source: Port, index: number, { from, to }: Pick<LineRequest, "from" | "to">): SearchState {
  const firstLegPenalty = isVertical(source.outward) === isFartherVertically(from, to) ? 0 : 1;

  return { point: source.point, heading: source.outward, cost: firstLegPenalty + offMiddleCost(source, from), start: index, previous: undefined };
}

/** Whether the target lies further away vertically than horizontally. */
function isFartherVertically(from: Box, to: Box): boolean {
  return Math.abs(centreTop(to) - centreTop(from)) > Math.abs(centreLeft(to) - centreLeft(from));
}

/** The card that has the box's edges, so that every later step meets one object per card whoever built the box. */
function cardMatching(cards: readonly Box[], box: Box, refusal: string): Box {
  const card = cards.find((candidate) => sameBox(candidate, box));
  enforce(card, refusal);

  return card;
}
