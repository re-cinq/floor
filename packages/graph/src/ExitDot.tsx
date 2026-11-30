import type { ElkLayout } from "./elk-layout";
import styles from "./run-graph.module.css";

interface ExitDotProps {
  node: ElkLayout["nodes"][number];
  exit: string;
}

/** The shared end of a row's off-path lines: a ring with a dot, like the exit terminal, and a bar joining the lines' ports. */
export default function ExitDot({ node, exit }: ExitDotProps) {
  const portYs = node.ports.map((port) => port.y);

  return (
    <g data-exit-dot={node.id.replace(/:exit$/, "")}>
      <title>{`ends the run at ${exit}`}</title>
      <line className={styles.exitBar} x1={node.x} x2={node.x} y1={Math.min(...portYs)} y2={Math.max(...portYs)} />
      <circle className={styles.exitRing} cx={node.x} cy={node.y} r={6} />
      <circle className={styles.exitCore} cx={node.x} cy={node.y} r={2.5} />
    </g>
  );
}
