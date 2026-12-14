// Tells the edges that turn back to a station already on the walk from the entry from the edges that go on.
import type { AssemblyLineDefinition, DefinitionEdge } from "../assembly-line-definition.js";
import { edgeKeyOf } from "./edge-key.js";
import { forwardEdgeFrom } from "./main-path.js";
import { outgoingEdgesOf } from "./node-edges.js";

export type EdgeKind = "forward" | "back";

/** What a walk has seen so far: the keys of the edges that turned back and the stations it entered. */
interface Walk {
  readonly backKeys: Set<string>;
  readonly entered: Set<string>;
}

/** The kind of each edge, in the order of the definition's edges: "back" when it returns to a station on the walk from the entry, else "forward". */
export function edgeKindsOf(definition: AssemblyLineDefinition): EdgeKind[] {
  const walk: Walk = { backKeys: new Set(), entered: new Set() };
  walkFrom(definition, [definition.entry], walk);

  return definition.edges.map((edge) => (walk.backKeys.has(edgeKeyOf(edge)) ? "back" : "forward"));
}

/** Walks depth-first from the last station of the route, the main-path edge first, and records each edge that turns back. */
function walkFrom(definition: AssemblyLineDefinition, route: readonly string[], walk: Walk): void {
  const station = route[route.length - 1];
  walk.entered.add(station);

  for (const edge of mainEdgeFirst(definition, station)) {
    const isBack = route.includes(edge.to);
    if (isBack) walk.backKeys.add(edgeKeyOf(edge));
    if (!isBack && !walk.entered.has(edge.to)) walkFrom(definition, [...route, edge.to], walk);
  }
}

/** The edges out of a station with the one the main line follows first. */
function mainEdgeFirst(definition: AssemblyLineDefinition, station: string): DefinitionEdge[] {
  const mainEdge = forwardEdgeFrom(definition, station);

  return [...outgoingEdgesOf(definition, station)].sort((left, right) => Number(right === mainEdge) - Number(left === mainEdge));
}
