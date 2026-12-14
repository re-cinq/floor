// Draws the arrowhead marker and the agent-border gradient, as Studio's ArrowMarkerDefs does.
import {
  AGENT_BORDER_GRADIENT,
  AGENT_BORDER_ID,
  AGENT_BORDER_STOPS,
  ARROW_HEAD_CLASS_NAME,
  ARROW_HEAD_PATH,
  ARROW_MARKER,
  ARROW_MARKER_ID,
} from "../graph-defs.js";
import { elementOf } from "./element-xml.js";

export function defsSvgOf(): string {
  const arrowHead = elementOf("path", { class: ARROW_HEAD_CLASS_NAME, d: ARROW_HEAD_PATH });
  const stops = AGENT_BORDER_STOPS.map(({ offset, className }) => elementOf("stop", { offset, class: className })).join("");

  return elementOf(
    "defs",
    {},
    elementOf("marker", { id: ARROW_MARKER_ID, ...ARROW_MARKER }, arrowHead) +
      elementOf("linearGradient", { id: AGENT_BORDER_ID, ...AGENT_BORDER_GRADIENT }, stops),
  );
}
