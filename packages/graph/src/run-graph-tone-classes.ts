// Tone → CSS class, in one place, so an edge stroke, glyph and label can never disagree about what "warn" looks like; maps are total over ConnectorTone.
import type { ConnectorTone } from "./graph-view-model.js";
import { edgeStrokeClassName, portFillClassName, textFillClassName } from "./tone-class-names.js";
import styles from "./run-graph.module.css";

// Join class names, dropping ones a CSS module does not define (e.g. `styles.forward` when `.forward` has no rule).
export function classes(...names: (string | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function edgeStrokeClass(tone: ConnectorTone): string {
  return styles[edgeStrokeClassName(tone)];
}

export function textFillClass(tone: ConnectorTone): string {
  return styles[textFillClassName(tone)];
}

export function portFillClass(tone: ConnectorTone | "in"): string {
  return styles[portFillClassName(tone)];
}
