// The total length of the wires of a placed metro map.
import type { AssemblyLineDefinition } from "../assembly-line-definition.js";
import { placedAt, type BandStation } from "./band-station.js";

/** The total wire length of the line's edges between the placed stations. */
export function wireLengthOf(definition: AssemblyLineDefinition, stations: ReadonlyMap<string, BandStation>): number {
  return definition.edges.reduce((total, edge) => total + distanceBetween(placedAt(stations, edge.from), placedAt(stations, edge.to)), 0);
}

/** The horizontal plus vertical distance between the centres of two stations. */
function distanceBetween(from: BandStation, to: BandStation): number {
  return Math.abs(from.x - to.x) + Math.abs(from.y - to.y);
}
