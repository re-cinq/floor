import { keptPerPoints } from "./kept-per-points.js";
import { isWithin, type Point } from "./box.js";
import { cellKey, GRID, headingIndexOf, isVerticalIndex, type Grid, type Heading, type HeadingIndex } from "./grid-cell.js";

/** The identity of a cell as a track of lines running along the axis of the heading. */
export function trackKey(grid: Grid, point: Point, heading: Heading): number {
  return trackOfCell(cellKey(grid, point), headingIndexOf(heading));
}

/** The track of a cell along the axis of the heading. */
export function trackOfCell(cell: number, heading: HeadingIndex): number {
  return cell * 2 + (isVerticalIndex(heading) ? 1 : 0);
}

/** The tracks a routed line takes, and the one beside each on either side inside the grid, which a later line may not run along. */
export const tracksOf = keptPerPoints((points, grid: Grid) => points.slice(1).flatMap((end, index) => segmentTracks(grid, points[index], end)));

/** The cells a routed line passes, each keyed by the axis the line runs along there, which a later line may cross at a price. */
export const crossingKeysOf = keptPerPoints((points, grid: Grid) =>
  points.slice(1).flatMap((end, index) => {
    const heading = headingOf(points[index], end);

    return cellsOf(points[index], end).map((cell) => trackKey(grid, cell, heading));
  }),
);

/** The cells a path of straight segments passes. */
export function cellsOfPath(points: readonly Point[]): Point[] {
  return points.slice(1).flatMap((end, index) => cellsOf(points[index], end));
}

/** The track of the steps that cross the track: the same cell, along the other axis. */
export function crossingTrack(track: number): number {
  return track ^ 1;
}

/** The tracks of one straight segment, with its two neighbours across. */
function segmentTracks(grid: Grid, start: Point, end: Point): number[] {
  const heading = headingOf(start, end);
  const across = heading === "south" ? { x: GRID, y: 0 } : { x: 0, y: GRID };

  return cellsOf(start, end)
    .flatMap((cell) => [-1, 0, 1].map((side) => ({ x: cell.x + across.x * side, y: cell.y + across.y * side })))
    .filter((cell) => isWithin(grid.bounds, cell))
    .map((cell) => trackKey(grid, cell, heading));
}

/** The axis a straight segment runs along, as a heading. */
function headingOf(start: Point, end: Point): Heading {
  return start.x === end.x ? "south" : "east";
}

/** Every grid cell of a straight segment, from start to end. */
function cellsOf(start: Point, end: Point): Point[] {
  const length = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) / GRID;
  const stepX = Math.sign(end.x - start.x) * GRID;
  const stepY = Math.sign(end.y - start.y) * GRID;

  return Array.from({ length: length + 1 }, (unused, index) => ({ x: start.x + stepX * index, y: start.y + stepY * index }));
}
