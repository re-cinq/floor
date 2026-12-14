// The stylesheet's plain class name of each badge kind, read by the React view through its CSS module and by the SVG writer as is.
import type { NodeBadgeKind } from "./node-badges.js";

export function badgeClassNameOf(kind: NodeBadgeKind) {
  return `badge-${kind}`;
}
