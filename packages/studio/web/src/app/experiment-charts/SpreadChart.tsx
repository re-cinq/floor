import type { ArmSummary, CellResult } from "@protocol";
import { decadesOf, dropRepeatedLabels, extent, scale, ticks } from "./chart-scale";
import { naturalSize } from "./svg-size";
import { formatTime, timeUnitOf, type TimeUnit } from "./time-axis";

const WIDTH = 480;
const ROW = 26;
const MARGIN = { left: 150, right: 16, top: 12, bottom: 44 };
const RADIUS = 4;
const TICK_COUNT = 5;
const HALF = 2;
const LABEL_GAP = 8;
const TICK_DROP = 14;
const CAPTION_INSET = 6;
const MARK_HEIGHT = 10;

interface Row {
  arm: string;
  values: number[];
  median: number;
}

interface Kind {
  heading: string;
  caption: string;
  shows: string;
  log: boolean;
  format: (value: number) => string;
}

const timeKindOf = (unit: TimeUnit): Kind => ({ heading: "Time", caption: `Time per cell (${unit.name})`, shows: "Spread of time across replicates: a dot for each done cell and a mark at the median, one row for each arm", log: false, format: (value) => formatTime(value, unit) });
const COST: Kind = { heading: "Cost", caption: "Cost per cell (USD, log scale)", shows: "Spread of cost across replicates: a dot for each priced done cell and a mark at the median, one row for each priced arm", log: true, format: (value) => `$${Number(value.toPrecision(2))}` };

/** One row for each arm: a dot for each done cell's time, and a mark at the median; a second strip for cost, for priced cells. */
export default function SpreadChart({ arms, cells, colours }: { arms: readonly ArmSummary[]; cells: readonly CellResult[]; colours: Record<string, string> }) {
  const done = cells.filter((cell) => cell.state === "done");
  const ranked = [...arms].sort((first, second) => first.rank - second.rank);
  const unit = timeUnitOf(Math.max(...done.map((cell) => cell.wall_ms), ...ranked.map((arm) => arm.wall_ms.median)));
  const timeRows = rowsOf(ranked, done, (cell) => cell.wall_ms / unit.millis, (arm) => arm.wall_ms.median / unit.millis);
  const costRows = rowsOf(ranked, done, (cell) => cell.cost_usd || undefined, (arm) => arm.cost_usd?.median || undefined);
  const unpriced = ranked.filter((arm) => arm.cost_usd === null).map((arm) => arm.arm);
  const free = ranked.filter((arm) => arm.cost_usd?.median === 0).map((arm) => arm.arm);

  return (
    <section>
      <h3>Spread across replicates</h3>
      {timeRows.length > 0 && <Strip rows={timeRows} kind={timeKindOf(unit)} colours={colours} />}
      {costRows.length === 0 ? <p>No arm has a cost yet</p> : <Strip rows={costRows} kind={COST} colours={colours} />}
      {unpriced.length > 0 && <p>{`Not drawn, unpriced: ${unpriced.join(", ")}`}</p>}
      {free.length > 0 && <p>{`Not drawn, $0: ${free.join(", ")}`}</p>}
    </section>
  );
}

/** The arms that have a median and at least one value, with the values of their done cells. */
function rowsOf(arms: readonly ArmSummary[], done: readonly CellResult[], valueOf: (cell: CellResult) => number | undefined, medianOf: (arm: ArmSummary) => number | undefined): Row[] {
  return arms.flatMap((arm) => {
    const median = medianOf(arm);
    const values = done.filter((cell) => cell.arm === arm.arm).flatMap((cell) => valueOf(cell) ?? []);

    return median === undefined || values.length === 0 ? [] : [{ arm: arm.arm, values, median }];
  });
}

function Strip({ rows, kind, colours }: { rows: Row[]; kind: Kind; colours: Record<string, string> }) {
  const height = MARGIN.top + rows.length * ROW + MARGIN.bottom;
  const domain = extent(rows.flatMap((row) => [...row.values, row.median]));
  const across = scale(domain, [MARGIN.left, WIDTH - MARGIN.right], { log: kind.log });
  const axisY = height - MARGIN.bottom;

  return (
    <svg {...naturalSize(WIDTH, height)} role="img" aria-label={kind.shows}>
      {dropRepeatedLabels(tickValuesOf(domain, kind), kind.format).map((tick) => (
        <text key={tick} x={across(tick)} y={axisY + TICK_DROP} textAnchor="middle" fontSize="10" fill="currentColor">{kind.format(tick)}</text>
      ))}
      <text x={(MARGIN.left + WIDTH - MARGIN.right) / HALF} y={height - CAPTION_INSET} textAnchor="middle" fontSize="11" fill="currentColor">{kind.caption}</text>
      {rows.map((row, index) => (
        <Dots key={row.arm} row={row} middle={MARGIN.top + index * ROW + ROW / HALF} across={across} kind={kind} colour={colours[row.arm] ?? "currentColor"} />
      ))}
    </svg>
  );
}

function Dots({ row, middle, across, kind, colour }: { row: Row; middle: number; across: (value: number) => number; kind: Kind; colour: string }) {
  return (
    <g>
      <text x={MARGIN.left - LABEL_GAP} y={middle} textAnchor="end" dominantBaseline="middle" fontSize="10" fill="currentColor">{row.arm}</text>
      {row.values.map((value, replicate) => (
        <circle key={replicate} cx={across(value)} cy={middle} r={RADIUS} fill={colour} fillOpacity={0.7}>
          <title>{`${row.arm}: ${kind.heading.toLowerCase()} ${kind.format(value)}`}</title>
        </circle>
      ))}
      <line x1={across(row.median)} x2={across(row.median)} y1={middle - MARK_HEIGHT / HALF} y2={middle + MARK_HEIGHT / HALF} stroke={colour} strokeWidth="2">
        <title>{`${row.arm}: median ${kind.format(row.median)}`}</title>
      </line>
    </g>
  );
}

/** Decades inside a log domain, or round values inside a linear one; the ends when fewer than two fall inside. */
function tickValuesOf([low, high]: [number, number], kind: Kind): number[] {
  const inside = kind.log ? decadesOf(low, high) : ticks(low, high, TICK_COUNT);

  return inside.length >= 2 ? inside : [low, high];
}
