import { describe, it, expect } from "vitest";
import { layoutMetro } from "./metro-layout";
import { isPassThrough } from "./metro/pass-through";
import { markerLine } from "./metro/line.fixtures";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import type { ElkLayout } from "./elk-layout";

const CIRCLE_CENTRE_FROM_TOP = 14;

function stopFactsOf(definition: AssemblyLineDefinition, { nodes }: ElkLayout) {
  return nodes
    .filter(({ id }) => isPassThrough(definition, id))
    .map(({ id, y: centreY, height, ports }) => ({
      id,
      height,
      portsBelowCircle: ports.filter((port) => port.y - (centreY - height / 2) > CIRCLE_CENTRE_FROM_TOP).map(({ edge, side }) => ({ edge, side })),
    }));
}

describe("layoutMetro with compact stops", () => {
  it.each([1, 2, 4])("meets every stop at its circle when four stations relay one line at boxAspect %i", async (boxAspect) => {
    const relays = markerLine({
      entry: "a",
      nodeIds: ["a", "b", "c", "d", "e", "done"],
      edges: [["a", "b", "always"], ["b", "c", "always"], ["c", "d", "always"], ["d", "e", "always"], ["e", "done", "always"]],
    });
    const layout = await layoutMetro(relays, undefined, { boxAspect, compactStops: true });

    expect(stopFactsOf(relays, layout)).toEqual(["b", "c", "d", "e"].map((id) => ({ id, height: 48, portsBelowCircle: [] })));
  });
});
