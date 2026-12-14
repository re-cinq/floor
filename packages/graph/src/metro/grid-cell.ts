import { isStrictlyInside, type Box, type Point } from "./box.js";

/** A way to leave a cell on the grid. */
export type Heading = "east" | "south" | "west" | "north";

/** What a heading means on the grid. */
interface Direction { step: Point; opposite: Heading; isVertical: boolean; index: number }

/** The grid every position and gap is rounded to, in px. */
export const GRID = 12;
export const HEADINGS: readonly Heading[] = ["east", "south", "west", "north"];
const DIRECTIONS: Record<Heading, Direction> = {
  east: { step: { x: 1, y: 0 }, opposite: "west", isVertical: false, index: 0 },
  south: { step: { x: 0, y: 1 }, opposite: "north", isVertical: true, index: 1 },
  west: { step: { x: -1, y: 0 }, opposite: "east", isVertical: false, index: 2 },
  north: { step: { x: 0, y: -1 }, opposite: "south", isVertical: true, index: 3 },
};

const UNIT_STEPS: readonly Point[] = HEADINGS.map((heading) => DIRECTIONS[heading].step);

/** Whether every side of the box lies on a grid line. */
export function isOnGrid({ left, top, right, bottom }: Box): boolean {
  return [left, top, right, bottom].every((side) => side % GRID === 0);
}

/** The point after the number of grid steps in the heading. */
export function move(point: Point, heading: Heading, steps: number): Point {
  const { step } = DIRECTIONS[heading];

  return { x: point.x + step.x * GRID * steps, y: point.y + step.y * GRID * steps };
}

/** The heading that points the opposite way. */
export function opposite(heading: Heading): Heading {
  return DIRECTIONS[heading].opposite;
}

/** Whether the heading runs north or south. */
export function isVertical(heading: Heading): boolean {
  return DIRECTIONS[heading].isVertical;
}

/** The cells of a region: its bounds, and how many cells make a row and a column. */
export interface Grid { bounds: Box; columns: number; rows: number }

/** The grid laid over the bounds, whose corner is a cell. */
export function gridOf(bounds: Box): Grid {
  return { bounds, columns: Math.floor((bounds.right - bounds.left) / GRID) + 1, rows: Math.floor((bounds.bottom - bounds.top) / GRID) + 1 };
}

/** The identity of a cell inside the grid, counted row by row from the corner of its bounds. */
export function cellKey(grid: Grid, point: Point): number {
  return ((point.y - grid.bounds.top) / GRID) * grid.columns + (point.x - grid.bounds.left) / GRID;
}

/** How many states the grid has, a cell reached in a heading being one. */
export function stateCount(grid: Grid): number {
  return grid.columns * grid.rows * HEADINGS.length;
}

/** The identity of a cell inside the grid, reached in a heading. */
export function stateKey(grid: Grid, point: Point, heading: Heading): number {
  return cellKey(grid, point) * HEADINGS.length + DIRECTIONS[heading].index;
}

/** The cell and heading a state key stands for. */
export function stateAt(grid: Grid, key: number): { point: Point; heading: Heading } {
  return { point: pointOfCell(grid, Math.floor(key / HEADINGS.length)), heading: HEADINGS[key % HEADINGS.length] };
}

/** The grid point a cell stands for. */
export function pointOfCell(grid: Grid, cell: number): Point {
  return { x: grid.bounds.left + (cell % grid.columns) * GRID, y: grid.bounds.top + Math.floor(cell / grid.columns) * GRID };
}

/** A mark for each cell of the grid that lies strictly inside one of the boxes, in a table that a lookup reads by cell. */
export function coveredCellsOf(grid: Grid, boxes: readonly Box[]): Uint8Array {
  return Uint8Array.from({ length: grid.columns * grid.rows }, (unused, cell) => (boxes.some((box) => isStrictlyInside(box, pointOfCell(grid, cell))) ? 1 : 0));
}

/** A heading as its position in HEADINGS, east to north, as the low bits of a state key hold it; odd for the vertical ones. */
export type HeadingIndex = number;

/** The cell a state key stands for. */
export function cellOfState(key: number): number {
  return key >> 2;
}

/** The heading a state key stands for. */
export function headingOfState(key: number): HeadingIndex {
  return key & 3;
}

/** The key of a cell reached in a heading. */
export function stateOfCell(cell: number, heading: HeadingIndex): number {
  return (cell << 2) | heading;
}

/** The position of the heading in HEADINGS. */
export function headingIndexOf(heading: Heading): HeadingIndex {
  return DIRECTIONS[heading].index;
}

/** Whether the heading runs north or south. */
export function isVerticalIndex(heading: HeadingIndex): boolean {
  return (heading & 1) === 1;
}

/** The heading that points the opposite way. */
export function oppositeIndex(heading: HeadingIndex): HeadingIndex {
  return (heading + 2) & 3;
}

/** The cell one step from the cell in the heading, or -1 when the step leaves the grid. */
export function neighbourCell(grid: Grid, cell: number, heading: HeadingIndex): number {
  const step = UNIT_STEPS[heading];
  const column = (cell % grid.columns) + step.x;
  const next = cell + step.x + step.y * grid.columns;
  const isOnColumns = column >= 0 && column < grid.columns;

  return isOnColumns && next >= 0 && next < grid.columns * grid.rows ? next : -1;
}

/** The offset of one grid step in the heading, in cells; shared, never changed. */
export function unitStepOfIndex(heading: HeadingIndex): Readonly<Point> {
  return UNIT_STEPS[heading];
}
