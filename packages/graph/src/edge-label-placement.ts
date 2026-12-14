// Where an edge label and the taken count beside it sit, read by the React view and by the SVG writer.
import type { LaidOutEdge } from "./layout.js";
import { countWidthOf } from "./metro/taken-count.js";

/** The label shifts left by the room the taken count takes, so label and count read as one centred run. */
export function edgeLabelXOf(edge: LaidOutEdge, takenCount: number): number {
  return edge.mid.x - countWidthOf(takenCount) / 2;
}

/** A label on a vertical run reads bottom to top; undefined when it stays level. */
export function verticalRotationOf(mid: LaidOutEdge["mid"], centreX: number): string | undefined {
  return mid.vertical ? `rotate(-90 ${centreX} ${mid.y})` : undefined;
}
