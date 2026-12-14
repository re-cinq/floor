// The arrowhead marker and the agent-border gradient a graph defines once, read by the React view and by the SVG writer so the definition and every reference to it cannot drift.
export const ARROW_MARKER_ID = "rgv-arrow";
// Referenced from the stylesheet as url(#rgv-agent-border); keep the two in step.
export const AGENT_BORDER_ID = "rgv-agent-border";

/** What a connector passes as its `markerEnd`. */
export const ARROW_MARKER_URL = `url(#${ARROW_MARKER_ID})`;

export const ARROW_MARKER = {
  markerWidth: "9",
  markerHeight: "8",
  refX: "7",
  refY: "4",
  orient: "auto-start-reverse",
  markerUnits: "userSpaceOnUse",
} as const;

export const ARROW_HEAD_CLASS_NAME = "arrowHead";
export const ARROW_HEAD_PATH = "M1 1 L7 4 L1 7 L2.6 4 Z";

export const AGENT_BORDER_GRADIENT = { x1: "0", y1: "0", x2: "1", y2: "1" } as const;

export const AGENT_BORDER_STOPS = [
  { offset: "0", className: "agentStopStart" },
  { offset: "0.5", className: "agentStopMiddle" },
  { offset: "1", className: "agentStopEnd" },
] as const;
