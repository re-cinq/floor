import { useEffect } from "react";
import type { DependencyList } from "react";

/** Asks once now and again each time the connection reopens. */
export function useAskOnReopen(reopened: ((listener: () => void) => () => void) | undefined, ask: () => void, dependencies: DependencyList) {
  useEffect(() => {
    const unreopen = reopened?.(ask);

    ask();

    return () => unreopen?.();
  }, dependencies);
}
