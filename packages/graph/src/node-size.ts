// The card size the layout uses: each card as wide as the longer of its title and its run-aware subtitle.
import type { AssemblyLineDefinition } from "./assembly-line-definition.js";
import type { NodeSize } from "./cards.js";
import type { StationVisits } from "./metro/station-visits.js";
import { nodeTitle } from "./node-tooltip.js";
import { typeFamilyOf } from "./node-type-family.js";
import { NODE_HEIGHT, NODE_WIDTH, cardWidthOf } from "./run-graph-geometry.js";
import { subtitleOf } from "./station-subtitle.js";

export function nodeSizeOf(
  definition: AssemblyLineDefinition,
  visits: ReadonlyMap<string, StationVisits> | undefined,
): NodeSize {
  const familyById = new Map(
    definition.nodes.map((node) => [node.id, typeFamilyOf(node.type)]),
  );

  return {
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
    widthOf: (nodeId: string) =>
      cardWidthOf(
        nodeTitle(nodeId),
        subtitleOf(familyById.get(nodeId) ?? "marker", visits?.get(nodeId)),
      ),
  };
}
