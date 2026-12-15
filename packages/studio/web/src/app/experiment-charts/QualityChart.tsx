import type { ArmSummary } from "@protocol";
import { decadesOf, dropRepeatedLabels, extent, scale, placeLabels, separateLabels, ticks } from "./chart-scale";
import { naturalSize } from "./svg-size";
import { formatTime, timeUnitOf, type TimeUnit } from "./time-axis";

const WIDTH = 480;
const HEIGHT = 280;
const MARGIN = { left: 56, right: 120, top: 28, bottom: 44 };
const TITLE_RISE = 14;
const RADIUS = 5;
const LABEL_GAP = 14;
const TICK_COUNT = 5;
const LABEL_OFFSET = 9;
const AXIS_LABEL_OFFSET = 8;
const HALF = 2;

export type Axis = "cost" | "time";

interface Copy {
  heading: string;
  xLabel: string;
  shows: string;
  format: (value: number) => string;
}

interface Point {
  arm: string;
  value: number;
  quality: number;
}

const valueOf = (axis: Axis, arm: ArmSummary, unit: TimeUnit) => (axis === "cost" ? arm.cost_usd?.median : arm.wall_ms.median / unit.millis);

/** A cost of 0 has no place on a log axis. */
const isFree = (axis: Axis, value: number | undefined) => axis === "cost" && value === 0;

const copyOf = (axis: Axis, unit: TimeUnit): Copy =>
  axis === "cost"
    ? { heading: "Quality against cost", xLabel: "Median cost per cell (USD, log scale)", shows: "Quality against median cost, one point for each priced arm", format: (value) => `$${Number(value.toPrecision(2))}` }
    : { heading: "Quality against time", xLabel: `Median time per cell (${unit.name})`, shows: "Quality against median time, one point for each arm", format: (value) => formatTime(value, unit) };

/** Quality of each arm against its median cost or time, one point for each arm that has the median. */
export default function QualityChart({ arms, colours, axis }: { arms: readonly ArmSummary[]; colours: Record<string, string>; axis: Axis }) {
  const unit = timeUnitOf(Math.max(...arms.map((arm) => arm.wall_ms.median)));
  const copy = copyOf(axis, unit);
  const points: Point[] = arms.flatMap((arm) => {
    const value = valueOf(axis, arm, unit);

    return value === undefined || isFree(axis, value) ? [] : [{ arm: arm.arm, value, quality: arm.quality }];
  });
  const unpriced = arms.filter((arm) => valueOf(axis, arm, unit) === undefined).map((arm) => arm.arm);
  const free = arms.filter((arm) => isFree(axis, valueOf(axis, arm, unit))).map((arm) => arm.arm);

  return (
    <section>
      <h3>{copy.heading}</h3>
      {points.length === 0 ? <p>No arm has a cost yet</p> : <Plot points={points} colours={colours} axis={axis} copy={copy} />}
      {unpriced.length > 0 && <p>{`Not drawn, unpriced: ${unpriced.join(", ")}`}</p>}
      {free.length > 0 && <p>{`Not drawn, $0: ${free.join(", ")}`}</p>}
    </section>
  );
}

function Plot({ points, colours, axis, copy }: { points: Point[]; colours: Record<string, string>; axis: Axis; copy: Copy }) {
  const domain = extent(points.map((point) => point.value));
  const across = scale(domain, [MARGIN.left, WIDTH - MARGIN.right], { log: axis === "cost" });
  const vertical = scale([0, 1], [HEIGHT - MARGIN.bottom, MARGIN.top]);
  const rows = separateLabels(points.map((point) => vertical(point.quality)), LABEL_GAP, MARGIN.top, HEIGHT - MARGIN.bottom);
  const spots = placeLabels(points.map((point) => ({ across: across(point.value), down: vertical(point.quality), text: point.arm })), rows, { offset: LABEL_OFFSET, gap: LABEL_GAP });

  return (
    <svg {...naturalSize(WIDTH, HEIGHT)} role="img" aria-label={copy.shows}>
      {dropRepeatedLabels(ticksOf(domain, axis), copy.format).map((tick) => (
        <text key={tick} x={across(tick)} y={HEIGHT - MARGIN.bottom + LABEL_GAP + AXIS_LABEL_OFFSET / HALF} textAnchor="middle" fontSize="10" fill="currentColor">{copy.format(tick)}</text>
      ))}
      {ticks(0, 1, TICK_COUNT).map((tick) => (
        <text key={tick} x={MARGIN.left - AXIS_LABEL_OFFSET} y={vertical(tick)} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="currentColor">{tick}</text>
      ))}
      <text x={(MARGIN.left + WIDTH - MARGIN.right) / HALF} y={HEIGHT - AXIS_LABEL_OFFSET / HALF} textAnchor="middle" fontSize="11" fill="currentColor">{copy.xLabel}</text>
      <text x={AXIS_LABEL_OFFSET} y={MARGIN.top - TITLE_RISE} fontSize="11" fill="currentColor">Quality</text>
      {points.map((point, index) => (
        <g key={point.arm}>
          <title>{`${point.arm}: quality ${point.quality.toFixed(2)}, ${copy.format(point.value)}`}</title>
          <circle cx={across(point.value)} cy={vertical(point.quality)} r={RADIUS} fill={colours[point.arm] ?? "currentColor"} />
          <text x={spots[index]!.across} y={spots[index]!.down} textAnchor={spots[index]!.anchor} dominantBaseline="middle" fontSize="10" fill="currentColor">{point.arm}</text>
        </g>
      ))}
    </svg>
  );
}

/** Decades inside a log domain, or round values inside a linear one; the ends when fewer than two fall inside. */
function ticksOf([low, high]: [number, number], axis: Axis): number[] {
  const inside = axis === "cost" ? decadesOf(low, high) : ticks(low, high, TICK_COUNT);

  return inside.length >= 2 ? inside : [low, high];
}
