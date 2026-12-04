import type { GraphLayout } from "./layout";
import styles from "./run-graph.module.css";

type StubNode = GraphLayout["nodes"][number];

interface DanglingStubProps {
  node: StubNode;
}

const BAR_HALF_LENGTH = 7;
const LABEL_GAP = 8;
const LABEL_DROP = 12;

/** Where an outcome leads to a line nobody starts: a short end bar with a warning beside it, on the side the line does not arrive from. */
export default function DanglingStub({ node }: DanglingStubProps) {
  const isLeftward = arrivesFromEast(node);

  return (
    <g data-stub={node.id.replace(/:stub$/, "")}>
      <line className={styles.stubBar} x1={node.x} x2={node.x} y1={node.y - BAR_HALF_LENGTH} y2={node.y + BAR_HALF_LENGTH} />
      <text
        className={styles.stubText}
        x={isLeftward ? node.x - LABEL_GAP : node.x + LABEL_GAP}
        y={node.y + LABEL_DROP}
        textAnchor={isLeftward ? "end" : undefined}
      >
        ⚠ nobody starts on it
      </text>
    </g>
  );
}

function arrivesFromEast({ x: centreX, ports }: StubNode): boolean {
  return ports.some((port) => port.x > centreX);
}
