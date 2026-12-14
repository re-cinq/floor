// Tells the viewport each new area to bring into view, keyed by value so an equal fresh object is ignored.
import { useEffect, type Dispatch } from "react";
import type { Box } from "./layout.js";
import type { ViewportAction } from "./viewport-state.js";

export function useRevealed(area: Box | undefined, coveredBelow: number | undefined, dispatch: Dispatch<ViewportAction>): void {
  const areaKey = area === undefined ? undefined : JSON.stringify(area);
  useEffect(() => {
    if (areaKey === undefined) return;
    dispatch({ type: "revealed", area: JSON.parse(areaKey) as Box, coveredBelow });
  }, [areaKey, coveredBelow, dispatch]);
}
