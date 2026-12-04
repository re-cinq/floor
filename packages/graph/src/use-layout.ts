// The layout of one assembly line: null until it resolves, and null when the layout function rejects.
import { useEffect, useState } from "react";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import type { ElkGraphOptions, NodeSize } from "./elk-graph";
import type { GraphLayout } from "./layout";
import { layoutMetro } from "./metro-layout";

/** Lays out the definition with the metro layout by default, ignoring results from replaced or unmounted effects. */
export function useLayout(
  definition: AssemblyLineDefinition,
  size?: NodeSize,
  layout: typeof layoutMetro = layoutMetro,
  options?: ElkGraphOptions,
): GraphLayout | null {
  const [laidOut, setLaidOut] = useState<GraphLayout | null>(null);

  useEffect(() => {
    let isStale = false;
    void layout(definition, size, options)
      .catch(() => null)
      .then((result) => {
        if (!isStale) setLaidOut(result);
      });

    return () => {
      isStale = true;
    };
  }, [definition, size, layout, options]);

  return laidOut;
}
