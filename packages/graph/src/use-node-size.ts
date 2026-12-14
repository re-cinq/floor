// The card size the layout uses, kept while the definition and the visits stay the same.
import { useMemo } from "react";
import type { AssemblyLineDefinition } from "./assembly-line-definition.js";
import type { StationVisits } from "./metro/station-visits.js";
import { nodeSizeOf } from "./node-size.js";

export function useNodeSize(
  definition: AssemblyLineDefinition,
  visits: ReadonlyMap<string, StationVisits> | undefined,
) {
  return useMemo(() => nodeSizeOf(definition, visits), [definition, visits]);
}
