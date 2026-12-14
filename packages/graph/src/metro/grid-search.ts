// Finds the cheapest route over cells and headings, where cards and bounds are walls and nothing else is.

// Costs are in grid-costs.ts; the search is guided by the lowest cost left, as if the grid were empty (see grid-estimate.ts).

// Crossing an earlier line and running alongside one are costs, not walls, and running alongside costs more than crossing ten lines.

import { isStrictlyInside, type Box, type Point } from "./box.js";
import { cellKey, cellOfState, headingOfState, HEADINGS, neighbourCell, oppositeIndex, pointOfCell, stateAt, stateCount, stateKey, stateOfCell, type Grid, type Heading, type HeadingIndex } from "./grid-cell.js";
import { TURN_COST } from "./grid-costs.js";
import { stepCostsOf } from "./grid-step-costs.js";
import { goalRowsOf, lowestRemainingCost, type Arrival } from "./grid-estimate.js";
import { trackOfCell } from "./line-tracks.js";
import { createCandidateQueue, type Candidate, type CandidateQueue } from "./candidate-queue.js";

/** One step of the search: a cell, the heading it was reached in, the cost so far, the position of the start it came from and the state before it. */
export interface SearchState { point: Point; heading: Heading; cost: number; start: number; previous: SearchState | undefined }
/** What the search avoids: the zone cells (the cells inside the cards with their clearance, marked) except on stub cells, the rooms (as they are, stub cells included), and anything outside the bounds, as walls; earlier lines' tracks and crossing cells, at a price. */
export interface Terrain { zoneCells: Uint8Array; rooms: readonly Box[]; grid: Grid; stubCells: ReadonlySet<number>; takenTracks: ReadonlySet<number>; crossedCells: ReadonlySet<number> }
/** Where a search starts and which states it accepts as arrival, each goal state keyed to its position among the goals. */
export interface SearchQuery { terrain: Terrain; starts: readonly SearchState[]; goals: ReadonlyMap<number, number>; goalCosts: readonly number[] }
/** A route's turning points, the position of the start it leaves from among the starts and the position of the goal it arrives at among the goals. */
export interface Route { points: Point[]; start: number; goal: number }

const UNKNOWN = 0;
const OPEN = 1;
const CLOSED = 2;
const NO_STATE = -1;
const NO_GOAL = -1;

/** A* over cells and headings, from every start at once to the goal state that is cheapest to reach, nothing when no goal can be reached. */
export function searchGrid({ terrain, starts, goals, goalCosts }: SearchQuery): Route | undefined {
  const frontier = frontierOf(terrain, goals);

  starts.forEach((start) => reachStart(frontier, start));

  for (let candidate = nextCurrent(frontier); candidate; candidate = nextCurrent(frontier)) {
    const goal = frontier.goalAt[candidate.key];
    const isGoal = goal !== NO_GOAL;

    if (isGoal && candidate.isArrival) return { points: cornersOf(terrain.grid, pathTo(frontier, candidate.key)), start: candidate.start, goal };
    if (isGoal) frontier.open.pushArrival(candidate.key, candidate.start, candidate.cost + goalCosts[goal]);
    if (!isGoal) enqueueSuccessors(candidate, frontier);
  }

  return undefined;
}

/** What a search keeps while it runs: the terrain, the cheapest cost found to each state with the state before it and the start it came from, which cells are open, what a step onto each track costs, the queue, and what is left to pay from a state. */
interface Frontier {
  terrain: Terrain;
  bestCosts: Float64Array;
  previous: Int32Array;
  startOf: Int32Array;
  goalAt: Int32Array;
  isOpenCell: (cell: number) => boolean;
  stepCosts: Float64Array;
  open: CandidateQueue;
  remaining: (key: number) => number;
}

/** A frontier with nothing reached yet. */
function frontierOf(terrain: Terrain, goals: ReadonlyMap<number, number>): Frontier {
  const count = stateCount(terrain.grid);

  return {
    terrain,
    bestCosts: new Float64Array(count).fill(Infinity),
    previous: new Int32Array(count).fill(NO_STATE),
    startOf: new Int32Array(count),
    goalAt: goalTableOf(count, goals),
    isOpenCell: rememberedPerCell(terrain),
    stepCosts: stepCostsOf(terrain.grid, terrain.takenTracks, terrain.crossedCells),
    open: createCandidateQueue(),
    remaining: remainingCostFrom(terrain, goals),
  };
}

/** The position of the goal that each state stands for, NO_GOAL for a state that is none. */
function goalTableOf(count: number, goals: ReadonlyMap<number, number>): Int32Array {
  const table = new Int32Array(count).fill(NO_GOAL);

  goals.forEach((goal, key) => table[key] = goal);

  return table;
}

/** Puts a start in the queue as a state reached at its own cost, with nothing before it. */
function reachStart(frontier: Frontier, start: SearchState): void {
  const key = stateKey(frontier.terrain.grid, start.point, start.heading);

  frontier.bestCosts[key] = start.cost;
  frontier.startOf[key] = start.start;
  enqueue(frontier, key, start.cost);
}

/** Queues the state, ranked by the cost so far and what is left to pay from it. */
function enqueue(frontier: Frontier, key: number, cost: number): void {
  frontier.open.pushState(key, frontier.startOf[key], cost, cost + frontier.remaining(key));
}

/** The next candidate that is not outdated: a state reached again at a lower cost leaves its earlier candidate behind, which has nothing left to offer. */
function nextCurrent(frontier: Frontier): Candidate | undefined {
  for (let candidate = frontier.open.pop(); candidate; candidate = frontier.open.pop()) {
    if (candidate.isArrival || candidate.cost <= frontier.bestCosts[candidate.key]) return candidate;
  }

  return undefined;
}

/** What is left to pay from a state to the nearest goal, as if the grid were empty, worked out once per cell and heading: a state is reached again at a lower cost, but what is left to pay from it stays the same. */
function remainingCostFrom({ grid }: Terrain, goals: ReadonlyMap<number, number>): (key: number) => number {
  const rows = goalRowsOf(grid, [...goals.keys()].map((key) => arrivalOf(grid, key)));
  const known = new Float64Array(stateCount(grid)).fill(NaN);

  return (key) => {
    if (Number.isNaN(known[key])) known[key] = lowestRemainingCost(rows, arrivalOf(grid, key));

    return known[key];
  };
}

/** The column, row and heading a state key stands for. */
function arrivalOf(grid: Grid, key: number): Arrival {
  const cell = cellOf(key);

  return { column: cell % grid.columns, row: Math.floor(cell / grid.columns), heading: headingOf(key) };
}

/** Whether a line may pass a cell of the grid, the rooms checked once per cell: the walls do not change during a search. */
function rememberedPerCell(terrain: Terrain): (cell: number) => boolean {
  const known = new Int8Array(terrain.grid.columns * terrain.grid.rows);

  return (cell) => {
    if (known[cell] === UNKNOWN) known[cell] = isOpen(terrain, pointOfCell(terrain.grid, cell)) ? OPEN : CLOSED;

    return known[cell] === OPEN;
  };
}

// The loop below runs millions of times and the test runner resolves an imported binding on every use, so it reads what it needs from local bindings.
const cellOf = cellOfState;
const headingOf = headingOfState;
const neighbourOf = neighbourCell;
const oppositeOf = oppositeIndex;
const stateOf = stateOfCell;
const trackOf = trackOfCell;
const turnCost = TURN_COST;
const HEADING_COUNT = HEADINGS.length;

/** Queues each state one step ahead, straight on or turning, that stays on open ground and is reached at a lower cost than before. */
function enqueueSuccessors(candidate: Candidate, frontier: Frontier): void {
  const cell = cellOf(candidate.key);
  const heading = headingOf(candidate.key);

  for (let ahead = 0; ahead < HEADING_COUNT; ahead += 1) enqueueAhead(candidate, frontier, { cell, heading, ahead });
}

/** One step: the cell it leaves, the heading it left the cell in and the heading it goes ahead in. */
interface Step { cell: number; heading: HeadingIndex; ahead: HeadingIndex }

/** Queues the state one step ahead in the heading, unless that turns back, leaves the grid, runs into a wall or is no cheaper than before. */
function enqueueAhead(candidate: Candidate, frontier: Frontier, { cell, heading, ahead }: Step): void {
  const next = neighbourOf(frontier.terrain.grid, cell, ahead);

  if (ahead === oppositeOf(heading) || next < 0 || !frontier.isOpenCell(next)) return;

  const cost = candidate.cost + (ahead === heading ? 0 : turnCost) + frontier.stepCosts[trackOf(next, ahead)];
  const key = stateOf(next, ahead);

  if (cost >= frontier.bestCosts[key]) return;

  frontier.bestCosts[key] = cost;
  frontier.previous[key] = candidate.key;
  frontier.startOf[key] = candidate.start;
  enqueue(frontier, key, cost);
}

/** Whether a line may pass a point inside the bounds: it is clear of every room, and of every zone unless it is a stub cell. */
export function isOpen(terrain: Terrain, point: Point): boolean {
  const isStub = terrain.stubCells.has(cellKey(terrain.grid, point));

  return !terrain.rooms.some((room) => isStrictlyInside(room, point)) && (isStub || !terrain.zoneCells[cellKey(terrain.grid, point)]);
}

/** The keys of the states from the start to this one. */
function pathTo({ previous }: Frontier, last: number): number[] {
  const path: number[] = [];

  for (let key = last; key !== NO_STATE; key = previous[key]) path.push(key);

  return path.reverse();
}

/** The points where the path starts, turns or ends. */
function cornersOf(grid: Grid, path: number[]): Point[] {
  return path.filter((key, index) => index === 0 || index === path.length - 1 || headingOfState(path[index + 1]) !== headingOfState(key)).map((key) => stateAt(grid, key).point);
}
