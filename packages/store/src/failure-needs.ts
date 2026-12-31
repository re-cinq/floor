// The `previous_error` and `previous_failures` needs of an open: filled from the node's earlier failed visits before the missing needs are judged, and never missing themselves.
import { FAILURE_NEEDS, previousErrorNeed, previousFailuresNeed } from "@re-cinq/floor-assembly-lines";
import type { Item, NeedSpec } from "./types.js";

/** Newest error first; a name no earlier visit has a text for is left out. */
export function failureNeeds(priorErrors: (string | null)[]): Record<string, string> {
  const filled = { previous_error: previousErrorNeed(priorErrors[0]), previous_failures: previousFailuresNeed(priorErrors) };

  return Object.fromEntries(Object.entries(filled).filter((entry): entry is [string, string] => entry[1] !== undefined));
}

export function floorItems(values: Record<string, string>): Record<string, Item> {
  return Object.fromEntries(Object.entries(values).map(([name, ref]): [string, Item] => [name, { kind: "value", ref, by: "floor" }]));
}

export function withFailuresOptional(needs: NeedSpec[], bind: Record<string, string> | undefined): NeedSpec[] {
  return needs.map((need) => (FAILURE_NEEDS.includes(bind?.[need.name] ?? need.name) ? { ...need, optional: true, fresh: false } : need));
}
