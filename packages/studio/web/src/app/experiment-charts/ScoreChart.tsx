import type { Summary } from "@protocol";
import { scale, ticks } from "./chart-scale";
import { naturalSize } from "./svg-size";
import { scorePartsOf, type ScoreParts } from "./score-parts";

const WIDTH = 480;
const ROW = 28;
const MARGIN = { left: 150, right: 16, top: 12, bottom: 44 };
const BAR = 18;
const TICK_COUNT = 5;
const HALF = 2;
const LABEL_GAP = 8;
const TICK_DROP = 14;
const CAPTION_INSET = 6;
const PARTS = [
  { key: "quality", label: "quality", opacity: 1 },
  { key: "cost", label: "cost", opacity: 0.65 },
  { key: "time", label: "time", opacity: 0.35 },
] as const;

/** One stacked bar for each arm in rank order: the weighted quality, cost and time scores, adding up to its score. */
export default function ScoreChart({ summary, colours }: { summary: Summary; colours: Record<string, string> }) {
  const rows = scorePartsOf(summary);
  const height = MARGIN.top + rows.length * ROW + MARGIN.bottom;
  const across = scale([0, 1], [MARGIN.left, WIDTH - MARGIN.right]);

  return (
    <section>
      <h3>Score by part</h3>
      <svg {...naturalSize(WIDTH, height)} role="img" aria-label="Score by part: a stacked bar for each arm in rank order, made of its weighted quality, cost and time scores">
        {ticks(0, 1, TICK_COUNT).map((tick) => (
          <text key={tick} x={across(tick)} y={height - MARGIN.bottom + TICK_DROP} textAnchor="middle" fontSize="10" fill="currentColor">{tick}</text>
        ))}
        <text x={(MARGIN.left + WIDTH - MARGIN.right) / HALF} y={height - CAPTION_INSET} textAnchor="middle" fontSize="11" fill="currentColor">Score (quality + cost + time, weighted)</text>
        {rows.map((row, index) => <Bar key={row.arm} row={row} top={MARGIN.top + index * ROW} across={across} colour={colours[row.arm]} />)}
      </svg>
    </section>
  );
}

function Bar({ row, top, across, colour }: { row: ScoreParts; top: number; across: (value: number) => number; colour: string | undefined }) {
  let start = 0;

  return (
    <g>
      <text x={MARGIN.left - LABEL_GAP} y={top + BAR / HALF} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="currentColor">{row.arm}</text>
      {PARTS.map((part) => {
        const value = row[part.key];
        const left = across(start);
        const width = across(start + value) - left;

        start += value;

        return (
          <rect key={part.key} x={left} y={top} width={width} height={BAR} fill={colour ?? "currentColor"} fillOpacity={part.opacity}>
            <title>{`${row.arm}: ${part.label} ${value.toFixed(2)}`}</title>
          </rect>
        );
      })}
    </g>
  );
}
