import type { LineEdge } from "@re-cinq/floor-contracts";
import type { LineView } from "@protocol";
import { edgeKeyOf } from "@re-cinq/floor-graph";
import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";

interface LineInspectorProps {
  edge: LineEdge;
  line: LineView;
  mainPathEdges: ReadonlySet<string>;
  onClose: () => void;
}

/** The line inspector's place. It reads the selected edge as sentences: what happens when its station reports its event, the station's own description of that outcome, whether it is on the main path and its iteration and unattended limits. */
export default function LineInspector({ edge, line, mainPathEdges, onClose }: LineInspectorProps) {
  const description = outcomeDescriptionOf(line, edge);
  const mainPath = mainPathEdges.has(edgeKeyOf(edge)) ? `On the main path, from ${line.entry} to ${line.exit}.` : "Off the main path: a loop back or a side exit.";

  return (
    <InspectorSheet label="Line inspector" heading="line" title={`${edge.from} → ${edge.to}`} fit onClose={onClose}>
      <div className={styles.lineBody}>
        <p>{describeEdge(edge)}</p>
        {description !== undefined && <p className={styles.stationWords}>{description}</p>}
        <p>{mainPath}</p>
        {edge.iterationMax !== undefined && <p>{`Taken at most ${times(edge.iterationMax)} in one run; one more ends the run as iteration_max.`}</p>}
        {edge.unattendedMax !== undefined && <p>{`Taken at most ${times(edge.unattendedMax)} in a row without a person answering; one more ends the run as iteration_max.`}</p>}
      </div>
    </InspectorSheet>
  );
}

function outcomeDescriptionOf(line: LineView, { from, on }: LineEdge): string | undefined {
  const station = line.nodes.find(({ id }) => id === from);

  return station?.outcomeDescriptions?.[on];
}

function describeEdge({ from, on, to }: LineEdge): string {
  return from === to ? `When ${from} reports ${on}, ${from} runs again.` : `When ${from} reports ${on}, the run goes on to ${to}.`;
}

function times(count: number): string {
  return count === 1 ? "once" : `${count} times`;
}
