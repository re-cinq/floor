// What a station card says: its title, and under it its subtitle.
import { cardSubtitleYOf, cardTitleYOf } from "./node-geometry.js";
import { UNREACHABLE_SUBTITLE } from "./station-subtitle.js";
import styles from "./run-graph.module.css";

export interface NodeTitleProps {
  title: string;
  subtitle: string;
  isUnreachable?: boolean;
  centerX: number;
  centerY: number;
}

export default function NodeTitle({
  title,
  subtitle,
  isUnreachable,
  centerX,
  centerY,
}: NodeTitleProps) {
  return (
    <>
      <text
        className={styles.nodeId}
        x={centerX}
        y={cardTitleYOf(centerY)}
        textAnchor="middle"
      >
        {title}
      </text>
      <text
        className={isUnreachable ? styles.nodeUnreachable : styles.nodeKind}
        x={centerX}
        y={cardSubtitleYOf(centerY)}
        textAnchor="middle"
      >
        {isUnreachable ? UNREACHABLE_SUBTITLE : subtitle}
      </text>
    </>
  );
}
