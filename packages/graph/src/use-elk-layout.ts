// The layout of one assembly line: null until it resolves; falls back to ELK when the layout function rejects.
import { useEffect, useState } from "react";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import type { ElkGraphOptions, NodeSize } from "./elk-graph";
import { type ElkLayout, layoutWithElk } from "./elk-layout";
import { layoutMetro } from "./metro-layout";

/** Lays out the definition (metro by default, ELK when that rejects), ignoring results from replaced or unmounted effects. */
export function useElkLayout(
  definition: AssemblyLineDefinition,
  size?: NodeSize,
  layout: typeof layoutWithElk | typeof layoutMetro = layoutMetro,
  options?: ElkGraphOptions,
): ElkLayout | null {
  const [laidOut, setLaidOut] = useState<ElkLayout | null>(null);

  useEffect(() => {
    let isStale = false;
    const attempt = layout(definition, size, options);
    void (layout === layoutWithElk ? attempt : attempt.catch(() => layoutWithElk(definition, size, options)))
      .catch(() => null)
      .then((result) => {
      if (!isStale) setLaidOut(result);
    });

    return () => {
      isStale = true;
    };
  },[definition, size, layout, options]);

  return laidOut;
}
