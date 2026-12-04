// A line from a card to itself leaves one border and comes back into it, its ends at least 24 px apart and its far stretch at least 24 px out, past the tracks of the lines drawn before it.

import { isWithin, type Box, type Point } from "./box";
import { isVertical, move, type Grid, type Heading } from "./grid-cell";
import { labelSpotOf, type LabelRequest } from "./line-labels";
import { cellsOfPath, crossingKeysOf } from "./line-tracks";
import { borderPortsOf, offMiddleCost, stubCellsOf, type Port } from "./ports";
import { isOpen, type Terrain } from "./grid-search";

/** A loop as its four points, the ports it leaves and enters by, and the box kept for its label when it has room for one. */
export interface Loop { points: Point[]; ports: [Port, Port]; labelBox?: Box }

const REACHES = [2, 3, 4];
const GAPS = [2, 3, 4];

/** What a loop's label needs: its size, the boxes it keeps clear of and the lines it must not land on. */
export type LoopLabel = Omit<LabelRequest, "points">;

/** The first loop on the card, nearest in reach and then gap, that lies on no taken track, clear of the zones and with a spot for its label, which it keeps as its label box; nothing when none is free. */
export function loopOn(card: Box, terrain: Terrain, label?: LoopLabel): Loop | undefined {
  const loop = REACHES.flatMap((reach) => GAPS.flatMap((gap) => loopsOf(card, reach, gap))).find((candidate) => isFree(candidate, terrain) && (!label || labelSpotOf(labelRequestOf(label, candidate))));

  return loop && { ...loop, labelBox: label && labelSpotOf(labelRequestOf(label, loop))?.box };
}

/** The request for the spot of a loop's label. */
function labelRequestOf(label: LoopLabel, { points }: Loop): LabelRequest {
  return { ...label, points };
}

/** Every loop of the reach and gap, from each port to the port the gap along its border, the one centred nearest the border's middle first. */
function loopsOf(card: Box, reach: number, gap: number): Loop[] {
  const ports = borderPortsOf(card);

  const loops = ports.flatMap((first) => {
    const second = ports.find(({ point, outward }) => outward === first.outward && sameAs(point, move(first.point, alongOf(first.outward), gap)));

    return second ? [{ points: [first.point, move(first.point, first.outward, reach), move(second.point, second.outward, reach), second.point], ports: [first, second] as [Port, Port] }] : [];
  });

  return loops.sort((first, second) => offCentreCost(first, card) - offCentreCost(second, card));
}

/** The cost of a loop's midpoint lying away from the middle of its border. */
function offCentreCost({ ports: [first, second] }: Loop, card: Box): number {
  const midpoint = { x: (first.point.x + second.point.x) / 2, y: (first.point.y + second.point.y) / 2 };

  return offMiddleCost({ point: midpoint, outward: first.outward }, card);
}

/** The heading that runs along the border a port leaves by. */
function alongOf(outward: Heading): Heading {
  return isVertical(outward) ? "east" : "south";
}

/** Whether two points are one. */
function sameAs(first: Point, second: Point): boolean {
  return first.x === second.x && first.y === second.y;
}

/** Whether the loop runs on no taken track and every cell it passes is one the search would allow. */
function isFree(loop: Loop, terrain: Terrain): boolean {
  const insideClearance = loop.ports.flatMap((port) => stubCellsOf(terrain.grid, port).slice(0, -1));
  const roomy = { ...terrain, stubCells: new Set(insideClearance) };

  return !runsOnTakenTrack(loop, terrain.grid, terrain.takenTracks) && cellsOfPath(loop.points).every((cell) => isWithin(terrain.grid.bounds, cell) && isOpen(roomy, cell));
}

/** Whether any cell of the loop lies on a track an earlier line took. */
function runsOnTakenTrack({ points }: Loop, grid: Grid, takenTracks: ReadonlySet<number>): boolean {
  return crossingKeysOf(points, grid).some((track) => takenTracks.has(track));
}
