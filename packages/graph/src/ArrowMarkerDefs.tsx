// The one arrowhead every connector points with; the marker id lives next to the marker so definition and reference cannot drift.
import styles from "./run-graph.module.css";
import {
  AGENT_BORDER_GRADIENT,
  AGENT_BORDER_ID,
  AGENT_BORDER_STOPS,
  ARROW_HEAD_CLASS_NAME,
  ARROW_HEAD_PATH,
  ARROW_MARKER,
  ARROW_MARKER_ID,
} from "./graph-defs.js";

export { ARROW_MARKER_URL } from "./graph-defs.js";

export default function ArrowMarkerDefs() {
  return (
    <defs>
      <marker id={ARROW_MARKER_ID} {...ARROW_MARKER}>
        <path className={styles[ARROW_HEAD_CLASS_NAME]} d={ARROW_HEAD_PATH} />
      </marker>
      <AgentBorderGradient />
    </defs>
  );
}

/** An AI step's border runs through the palette, so the work a model does reads apart from every other step (run-viz FR4.1h). */
function AgentBorderGradient() {
  return (
    <linearGradient id={AGENT_BORDER_ID} {...AGENT_BORDER_GRADIENT}>
      {AGENT_BORDER_STOPS.map(({ offset, className }) => (
        <stop key={offset} offset={offset} className={styles[className]} />
      ))}
    </linearGradient>
  );
}
