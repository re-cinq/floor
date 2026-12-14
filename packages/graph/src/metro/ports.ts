// A line may meet a card at any grid point of its borders, away from the corners; the nearer the middle, the cheaper.

import { centreLeft, centreTop, type Box, type Point } from "./box.js";
import { cellKey, GRID, isVertical, move, type Grid, type Heading } from "./grid-cell.js";

/** Where a line meets a card, and the heading that leads away from the card. */
export interface Port { point: Point; outward: Heading }

export const CLEARANCE = 24;
const CORNER_CLEARANCE = 12;
/** The port cell and the cells across the card's clearance, so that a line can leave or enter a card though its clearance is closed to lines. */
const STUB_LENGTH = CLEARANCE / GRID + 1;
const MIDDLE_COST_PER_PX = 1 / 30;

/** Every grid point of the card's borders at least CORNER_CLEARANCE from its corners, where a line may meet the card. */
export function borderPortsOf(box: Box): Port[] {
  const across = (from: number, to: number): number[] => Array.from({ length: Math.floor((to - from) / GRID) - 1 }, (unused, step) => from + CORNER_CLEARANCE + step * GRID);
  const columns = across(box.left, box.right);
  const rows = across(box.top, box.bottom);

  return [
    ...rows.map((row): Port => ({ point: { x: box.right, y: row }, outward: "east" })),
    ...columns.map((column): Port => ({ point: { x: column, y: box.bottom }, outward: "south" })),
    ...rows.map((row): Port => ({ point: { x: box.left, y: row }, outward: "west" })),
    ...columns.map((column): Port => ({ point: { x: column, y: box.top }, outward: "north" })),
  ];
}

/** The small cost of meeting the card away from the middle of the port's border, far below a turn. */
export function offMiddleCost(port: Port, box: Box): number {
  const offset = isVertical(port.outward) ? port.point.x - centreLeft(box) : port.point.y - centreTop(box);

  return Math.abs(offset) * MIDDLE_COST_PER_PX;
}

/** The cells a line may use to leave or enter a port, though they lie inside the card's clearance. */
export function stubCellsOf(grid: Grid, port: Port): number[] {
  return Array.from({ length: STUB_LENGTH }, (unused, steps) => cellKey(grid, move(port.point, port.outward, steps)));
}
