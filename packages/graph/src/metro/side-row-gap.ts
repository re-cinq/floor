// Side-row gap rule: lines count when two or more join the same two stations, either direction, one a main station and the other a side station; the same rule widens the gap under a band's side row to the next band's main row.
import type { AssemblyLineDefinition, DefinitionEdge } from "../assembly-line-definition.js";
import { edgeLabelOf } from "../cards.js";
import { pairKeyOf } from "./edge-key.js";
import { GRID } from "./grid-cell.js";

/** The space between one band's card bottoms and the next band's card tops, in px. */
export const BAND_GAP = 96;

/** The air kept around a label, in px. */
const LABEL_AIR = 28;

/** The room an upright label of the width needs: its width plus air, rounded up to the grid. */
export function labelRoomFor(labelWidth: number): number {
  return Math.ceil((labelWidth + LABEL_AIR) / GRID) * GRID;
}

/** The gap between a band's main row and its side row: a band gap, or more when a label on lines bundled between a main station and a side station of the band needs it. */
export function sideRowGap(definition: AssemblyLineDefinition, mainIds: readonly string[], sideIds: readonly string[]): number {
  const bundled = bundledLinesOf(definition, mainIds, sideIds);

  return Math.max(BAND_GAP, ...bundled.map((edge) => labelRoomFor(edgeLabelOf(edge).width)));
}

/** The lines that join one main station and one side station of the band, when two or more lines join that same pair in either direction. */
function bundledLinesOf(definition: AssemblyLineDefinition, mainIds: readonly string[], sideIds: readonly string[]): DefinitionEdge[] {
  const crossing = definition.edges.filter((edge) => joinsMainAndSide(edge, mainIds, sideIds));

  return crossing.filter((edge) => crossing.filter((other) => pairKeyOf(other) === pairKeyOf(edge)).length >= 2);
}

/** Whether the line runs between a main station and a side station of the band, in either direction. */
function joinsMainAndSide({ from, to }: DefinitionEdge, mainIds: readonly string[], sideIds: readonly string[]): boolean {
  return (mainIds.includes(from) && sideIds.includes(to)) || (sideIds.includes(from) && mainIds.includes(to));
}
