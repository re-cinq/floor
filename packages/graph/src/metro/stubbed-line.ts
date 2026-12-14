// A line with a stub station standing in for every station its lines name but no node declares.
import type { AssemblyLineDefinition, DefinitionEdge, DefinitionNode } from "../assembly-line-definition.js";
import { sourceStubIdOf, targetStubIdOf } from "../cards.js";
import { declaredIdsOf } from "./declared-ids.js";

/** The line with a stub station as the source of every line from, and the target of every line to, a station no node declares. */
export function stubbedDefinitionOf(definition: AssemblyLineDefinition): AssemblyLineDefinition {
  const declaredIds = declaredIdsOf(definition);
  const stubIdsOf = (edge: DefinitionEdge): string[] => [
    ...(declaredIds.has(edge.to) ? [] : [targetStubIdOf(edge)]),
    ...(declaredIds.has(edge.from) ? [] : [sourceStubIdOf(edge)]),
  ];

  const stubIds = definition.edges.flatMap(stubIdsOf);

  return {
    ...definition,
    nodes: [...definition.nodes, ...stubIds.map((id): DefinitionNode => ({ id, type: "marker" }))],
    edges: definition.edges.map((edge) => ({
      ...edge,
      from: declaredIds.has(edge.from) ? edge.from : sourceStubIdOf(edge),
      to: declaredIds.has(edge.to) ? edge.to : targetStubIdOf(edge),
    })),
  };
}
