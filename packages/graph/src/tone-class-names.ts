// Tone -> the stylesheet's plain class name (and a port's tone), read by the React view through its CSS module and by the SVG writer as is.
import type { ConnectorTone } from "./graph-view-model.js";

const EDGE_STROKE_NAME = {
  ok: "toneOk",
  warn: "toneWarn",
  err: "toneErr",
  neutral: "toneNeutral",
} as const satisfies Record<ConnectorTone, string>;

const TEXT_FILL_NAME = {
  ok: "outOk",
  warn: "outWarn",
  err: "outErr",
  neutral: "outNeutral",
} as const satisfies Record<ConnectorTone, string>;

const PORT_FILL_NAME = {
  ok: "portOk",
  warn: "portWarn",
  err: "portErr",
  neutral: "portNeutral",
  in: "portIn",
} as const satisfies Record<ConnectorTone | "in", string>;

/** A port's tone: an in-port is "in"; an out-port takes its line's tone, neutral when it has no line. */
export function portToneOf(
  port: { side: string; edge: string },
  toneByEdge: ReadonlyMap<string, ConnectorTone>,
): ConnectorTone | "in" {
  return port.side === "in" ? "in" : (toneByEdge.get(port.edge) ?? "neutral");
}

export function edgeStrokeClassName(tone: ConnectorTone) {
  return EDGE_STROKE_NAME[tone];
}

export function textFillClassName(tone: ConnectorTone) {
  return TEXT_FILL_NAME[tone];
}

export function portFillClassName(tone: ConnectorTone | "in") {
  return PORT_FILL_NAME[tone];
}

/** An edge path's classes: the stroke, the dash of a line that turns back (a forward line has no class), the tone, and what the emphasis and a run's taking add. */
export function edgePathClassNamesOf(
  kind: "forward" | "back" | "self",
  { tone, emphasis, taken }: { tone: ConnectorTone; emphasis: "outgoing" | "other" | undefined; taken: boolean | undefined },
): string[] {
  const names = ["edge", edgeStrokeClassName(tone)];
  if (kind !== "forward") names.splice(1, 0, kind);
  if (emphasis === "outgoing") names.push("outgoing");
  if (emphasis === "other") names.push("dim");
  if (taken) names.push("taken");

  return names;
}
