import type { GraphLayout } from "./layout.js";
import { STUB_TEXT, stubGeometryOf } from "./dangling-stub-geometry.js";
import styles from "./run-graph.module.css";

type StubNode = GraphLayout["nodes"][number];

interface DanglingStubProps {
  node: StubNode;
}

/** Where an outcome leads to a line nobody starts: a short end bar with a warning beside it, on the side the line does not arrive from. */
export default function DanglingStub({ node }: DanglingStubProps) {
  const { stubId, barX, barTop, barBottom, textX, textY, textAnchor } = stubGeometryOf(node);

  return (
    <g data-stub={stubId}>
      <line className={styles.stubBar} x1={barX} x2={barX} y1={barTop} y2={barBottom} />
      <text className={styles.stubText} x={textX} y={textY} textAnchor={textAnchor}>
        {STUB_TEXT}
      </text>
    </g>
  );
}
