// A lower bound on what is left to pay, from a state to the nearest goal, as if the grid were empty: every turn and every step that no route can avoid.

import { isVerticalIndex, oppositeIndex, unitStepOfIndex, type Grid, type HeadingIndex } from "./grid-cell.js";
import { STEP_COST, TURN_COST } from "./grid-costs.js";

/** A cell, as its column and row, and the heading a route reaches it in. */
export interface Arrival { column: number; row: number; heading: HeadingIndex }

/** Goals that arrive in one heading along one line across it, as a card's border does: the coordinate of that line, the positions of the goals along it in order, and for each position along it the index of the first goal not before it. */
export interface GoalRow { isAlongColumns: boolean; heading: HeadingIndex; cross: number; positions: Int32Array; firstAtOrAfter: Int32Array }

/** The goals gathered into rows: the goals of a row share a heading and the line across it, so that the nearest of them to a cell is found without trying each. */
export function goalRowsOf(grid: Grid, goals: readonly Arrival[]): GoalRow[] {
  const rows = new Map<string, Arrival[]>();

  goals.forEach((goal) => rows.set(rowKeyOf(goal), [...(rows.get(rowKeyOf(goal)) ?? []), goal]));

  return [...rows.values()].map((row) => rowOf(grid, row));
}

/** The least that any route from the cell, reached in the heading, still pays to reach one of the goals; it never exceeds the real cost, and one step never lowers it by more than the step costs. */
export function lowestRemainingCost(rows: readonly GoalRow[], from: Arrival): number {
  let lowest = Infinity;

  for (const row of rows) lowest = cheaper(lowest, lowestRemainingCostToRow(row, from));

  return lowest;
}

/** The least cost to a goal of the row: within a row the turns depend only on whether a goal lies before, level with or past the arrival along the row, and the steps grow with the distance, so only the goal on either side and the one level can be the cheapest. */
function lowestRemainingCostToRow(row: GoalRow, from: Arrival): number {
  const first = row.firstAtOrAfter[row.isAlongColumns ? from.column : from.row];
  const end = Math.min(first + 2, row.positions.length);
  let lowest = Infinity;

  for (let index = Math.max(first - 1, 0); index < end; index += 1) lowest = cheaper(lowest, remainingCostToGoalOf(row, row.positions[index], from));

  return lowest;
}

/** The lower of two costs, which a search reads millions of times: a comparison is cheaper than Math.min. */
function cheaper(first: number, second: number): number {
  return second < first ? second : first;
}

/** The goals of one row, ordered along it. */
function rowOf(grid: Grid, goals: Arrival[]): GoalRow {
  const { heading } = goals[0];
  const isAlongColumns = isVerticalIndex(heading);
  const along = (goal: Arrival): number => (isAlongColumns ? goal.column : goal.row);
  const positions = Int32Array.from(goals.map(along).sort((first, second) => first - second));
  const length = (isAlongColumns ? grid.columns : grid.rows) + 1;

  return { isAlongColumns, heading, cross: isAlongColumns ? goals[0].row : goals[0].column, positions, firstAtOrAfter: Int32Array.from({ length }, (unused, value) => indexAtOrAfter(positions, value)) };
}

/** The index of the first position that is not before the value, or the number of positions when all are before it. */
function indexAtOrAfter(positions: Int32Array, value: number): number {
  const index = positions.findIndex((position) => position >= value);

  return index === -1 ? positions.length : index;
}

/** What the goals of a row share: the heading and the coordinate across it. */
function rowKeyOf({ column, row, heading }: Arrival): string {
  return `${heading}:${isVerticalIndex(heading) ? row : column}`;
}

// The estimate runs millions of times and the test runner resolves an imported binding on every use, so it reads the costs from local bindings.
const stepCost = STEP_COST;
const turnCost = TURN_COST;

/** The turns and steps that no route from the arrival to the goal at the position along the row can avoid. */
function remainingCostToGoalOf(row: GoalRow, position: number, from: Arrival): number {
  const across = (row.isAlongColumns ? position : row.cross) - from.column;
  const down = (row.isAlongColumns ? row.cross : position) - from.row;
  const steps = Math.abs(across) + Math.abs(down);

  return stepCost * steps + turnCost * TURNS[turnsIndexOf(from.heading, row.heading, sideOf(across), sideOf(down))];
}

/** The side of the goal an offset stands for: -1 before, 0 level, 1 past. */
function sideOf(offset: number): number {
  if (offset === 0) return 0;

  return offset > 0 ? 1 : -1;
}

/** The fewest turns for every heading, arrival heading and side of the goal, the sides being the signs of the offset: the turns depend on nothing else, so they are worked out once. */
const TURNS = Int8Array.from({ length: 4 * 4 * 3 * 3 }, (unused, index) => {
  const sides = [-1, 0, 1];

  return fewestTurns(sides[Math.floor(index / 3) % 3], sides[index % 3], Math.floor(index / 36), Math.floor(index / 9) % 4);
});

/** Where the fewest turns of a heading, arrival heading and offset signs sit in TURNS. */
function turnsIndexOf(heading: HeadingIndex, arrival: HeadingIndex, acrossSign: number, downSign: number): number {
  return ((heading * 4 + arrival) * 3 + acrossSign + 1) * 3 + downSign + 1;
}

/** The fewest turns of a route that goes on in the heading, covers the offset (across and down) and arrives in the arrival heading, never reversing. */
function fewestTurns(across: number, down: number, heading: HeadingIndex, arrival: HeadingIndex): number {
  if (arrival === heading) return turnsToSameHeading(across, down, heading);

  return arrival === oppositeIndex(heading) ? turnsToOppositeHeading(across, down, heading) : turnsToCrossHeading(across, down, heading, arrival);
}

/** None when the goal lies straight ahead, else two turns when it lies ahead and aside, else four. */
function turnsToSameHeading(across: number, down: number, heading: HeadingIndex): number {
  const ahead = reach(across, down, heading);

  if (ahead >= 0 && isOnLineOf(across, down, heading)) return 0;

  return ahead > 0 ? 2 : 4;
}

/** Four turns when the goal lies on the line of the heading, else two. */
function turnsToOppositeHeading(across: number, down: number, heading: HeadingIndex): number {
  return isOnLineOf(across, down, heading) ? 4 : 2;
}

/** One turn when the goal lies ahead or level and on the side the arrival points to, else three. */
function turnsToCrossHeading(across: number, down: number, heading: HeadingIndex, arrival: HeadingIndex): number {
  return reach(across, down, heading) >= 0 && reach(across, down, arrival) > 0 ? 1 : 3;
}

/** Whether the offset has no part across the heading. */
function isOnLineOf(across: number, down: number, heading: HeadingIndex): boolean {
  return (isVerticalIndex(heading) ? across : down) === 0;
}

/** How far the offset reaches in the heading; negative when it points away. */
function reach(across: number, down: number, heading: HeadingIndex): number {
  const ahead = unitStepOfIndex(heading);

  return Math.sign(across * ahead.x + down * ahead.y);
}
