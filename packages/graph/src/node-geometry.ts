// Where each part of a node sits, from the layout's centre point: shared by the React view and the SVG writer.
import type { LaidOutNode } from "./layout.js";

// The type mark's centre from the box's top-left: inside the corner, clear of the text to its right.
export const GLYPH_INSET = 11;
export const BOX_RADIUS = 10;
export const PORT_RADIUS = 4;
export const TERMINAL_RING_RADIUS = 11;
export const TERMINAL_CORE_RADIUS = 5;
const TITLE_BASELINE_INSET = 4;
const TERMINAL_TITLE_DROP = 24;
const TITLE_RISE = 2;
const SUBTITLE_DROP = 12;

/** The box's top-left, from the layout's CENTRE point. The layout places node centres so edges can aim at them; SVG rects are drawn from a corner. */
export function boxOf(node: LaidOutNode, height: number) {
  return {
    top: node.y - height / 2,
    leftEdge: node.x - node.width / 2,
    width: node.width,
  };
}

export function cardTitleYOf(centerY: number): number {
  return centerY - TITLE_RISE;
}

export function cardSubtitleYOf(centerY: number): number {
  return centerY + SUBTITLE_DROP;
}

export function terminalTitleYOf(node: LaidOutNode): number {
  return node.titleBox ? node.titleBox.maxY - TITLE_BASELINE_INSET : node.y + TERMINAL_TITLE_DROP;
}
