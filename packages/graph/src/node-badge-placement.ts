// Where the pills of a node's badges sit on its top edge, right-aligned: shared by the React view and the SVG writer.
import type { NodeBadge } from "./node-badges.js";

const CHAR_WIDTH = 6.4;
const PILL_PADDING = 12;
export const PILL_HEIGHT = 15;
const PILL_TEXT_DROP = 3.5;
const PILL_GAP = 4;
const RIGHT_INSET = 10;

/** The pill's top: it straddles the node's top edge. */
export function pillTopOf(nodeTop: number): number {
  return nodeTop - PILL_HEIGHT / 2;
}

export function pillTextYOf(nodeTop: number): number {
  return nodeTop + PILL_TEXT_DROP;
}

export interface PlacedBadge {
  badge: NodeBadge;
  left: number;
  width: number;
}

/** Each pill's left edge, laid from the right inset leftwards in the order given. */
export function placeBadges(badges: readonly NodeBadge[], rightEdge: number): PlacedBadge[] {
  return badges.reduce<PlacedBadge[]>((placed, badge) => {
    const width = badge.label.length * CHAR_WIDTH + PILL_PADDING;
    const right = placed.length === 0 ? rightEdge - RIGHT_INSET : placed[placed.length - 1].left - PILL_GAP;

    return [...placed, { badge, left: right - width, width }];
  }, []);
}
