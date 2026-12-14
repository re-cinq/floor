// The tags a node wears straddling its top edge, right-aligned: each is a word in a pill, so none rests on colour.
import { badgeClassNameOf } from "./badge-class-name.js";
import type { NodeBadge } from "./node-badges.js";
import { PILL_HEIGHT, pillTextYOf, pillTopOf, placeBadges } from "./node-badge-placement.js";
import styles from "./run-graph.module.css";

export interface NodeBadgesProps {
  badges: readonly NodeBadge[];
  /** The box's right edge and top. */
  rightEdge: number;
  top: number;
}

export default function NodeBadges({ badges, rightEdge, top }: NodeBadgesProps) {
  return (
    <>
      {placeBadges(badges, rightEdge).map(({ badge, left, width }) => (
        <g key={badge.kind} data-badge={badge.kind} className={`${styles.badge} ${styles[badgeClassNameOf(badge.kind)]}`}>
          <title>{badge.description}</title>
          <rect x={left} y={pillTopOf(top)} width={width} height={PILL_HEIGHT} rx={PILL_HEIGHT / 2} />
          <text x={left + width / 2} y={pillTextYOf(top)} textAnchor="middle">
            {badge.label}
          </text>
        </g>
      ))}
    </>
  );
}
