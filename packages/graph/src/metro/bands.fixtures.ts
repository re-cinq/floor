// Requests for placeBands that the placement and refusal tests build from.
import { singleReviewDefinition } from "../definition.fixtures";
import type { AssemblyLineDefinition } from "../assembly-line-definition";
import type { BandRequest } from "./bands";

export const gridCardSize = { width: 144, height: 48 };

/** A request with one band and no stations, overridden by what a test varies. */
export function requestFor(overrides: Partial<BandRequest>): BandRequest {
  return { definition: singleReviewDefinition, main: [], sizes: new Map(), bandCount: 1, sideBands: new Map(), ...overrides };
}

/** A line of agent stations from the first id to the last, with the given edges. */
export function lineOf(name: string, ids: string[], edges: AssemblyLineDefinition["edges"]): AssemblyLineDefinition {
  return {
    name,
    description: `The ${name} line.`,
    version: 1,
    entry: ids[0],
    exit: ids[ids.length - 1],
    nodes: ids.map((id) => ({ id, type: "agent" })),
    edges,
  };
}

/** Four main stations a to d in two bands and a side station s in band 0, joined by the main hops and the given side edges. */
export function sideCardNearDropRequest(name: string, sideEdges: AssemblyLineDefinition["edges"]): BandRequest {
  const ids = ["a", "b", "c", "d", "s"];

  return requestFor({
    definition: lineOf(name, ids, [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "c", to: "d", on: "success" },
      ...sideEdges,
    ]),
    main: ["a", "b", "c", "d"],
    sizes: new Map(ids.map((id) => [id, gridCardSize])),
    bandCount: 2,
    sideBands: new Map([["s", 0]]),
  });
}
