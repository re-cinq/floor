// What one grid step onto a cell costs, besides a turn: a step costs little, running along a track of an earlier line costs more than crossing ten lines, and crossing one costs more than any turn.

import type { Grid } from "./grid-cell.js";
import { CROSSING_COST, CROWDING_COST, STEP_COST } from "./grid-costs.js";
import { crossingTrack } from "./line-tracks.js";

/** The cost of a step onto each track, a cell along an axis, laid out as the tracks are keyed, so that a lookup reads it by track. */
export function stepCostsOf(grid: Grid, takenTracks: ReadonlySet<number>, crossedTracks: ReadonlySet<number>): Float64Array {
  const costs = new Float64Array(grid.columns * grid.rows * 2).fill(STEP_COST);

  takenTracks.forEach((track) => costs[track] += CROWDING_COST);
  crossedTracks.forEach((track) => costs[crossingTrack(track)] += CROSSING_COST);

  return costs;
}
