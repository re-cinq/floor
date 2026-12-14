import type { DefinitionEdge } from "../assembly-line-definition.js";

/** The one identity of an edge on the metro map: "<from>|<to>|<on>". */
export function edgeKeyOf({ from, to, on }: Pick<DefinitionEdge, "from" | "to" | "on">): string {
  return `${from}|${to}|${on}`;
}

/** The same key for a pair of stations whichever way the line runs. */
export function pairKeyOf({ from, to }: Pick<DefinitionEdge, "from" | "to">): string {
  return [from, to].sort().join(" ");
}
