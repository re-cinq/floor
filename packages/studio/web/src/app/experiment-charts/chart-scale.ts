/** Scales and ticks for the experiment charts, ported from loop-bench's site/js/plot.js. */

type Pair = readonly [number, number];

const SINGLE_VALUE_PADDING = 0.1;
const DECADE = 10;
const FIVE = 5;
const NICE_STEPS = [1, 2, FIVE, DECADE];
const DEFAULT_TICK_COUNT = FIVE;
const EDGE_TOLERANCE = 1e-9;
const FLOAT_DIGITS = 12;

/** Maps a value of `domain` onto `range`, linearly or by its logarithm. */
export function scale(domain: Pair, range: Pair, options: { log?: boolean } = {}): (value: number) => number {
  const map = options.log ? Math.log : (value: number) => value;
  const start = map(domain[0]);
  const span = map(domain[1]) - start || 1;

  return (value) => range[0] + ((map(value) - start) / span) * (range[1] - range[0]);
}

/** Smallest and largest of the values; a single value is widened by 10 % on each side. */
export function extent(values: readonly number[]): [number, number] {
  const low = Math.min(...values);
  const high = Math.max(...values);
  if (low !== high) return [low, high];
  const pad = (low === 0 ? 1 : Math.abs(low)) * SINGLE_VALUE_PADDING;

  return [low - pad, low + pad];
}

/** Round tick values (1, 2 or 5 times a power of ten) from `low` to `high`, about `count` of them. */
export function ticks(low: number, high: number, count = DEFAULT_TICK_COUNT): number[] {
  if (low === high) return [low];
  const raw = (high - low) / count;
  const magnitude = DECADE ** Math.floor(Math.log10(raw));
  const step = magnitude * (NICE_STEPS.find((multiple) => raw <= multiple * magnitude) ?? DECADE);
  const first = Math.ceil(low / step - EDGE_TOLERANCE);
  const last = Math.floor(high / step + EDGE_TOLERANCE);

  return [...Array(Math.max(0, last - first + 1)).keys()].map((index) => Number(((first + index) * step).toPrecision(FLOAT_DIGITS)));
}

/** Moves label positions at least `gap` apart inside `[low, high]`; the result keeps the input order. */
export function separateLabels(positions: readonly number[], gap: number, low: number, high: number): number[] {
  const order = [...positions.keys()].sort((left, right) => positions[left]! - positions[right]!);
  const placed = order.map((index) => Math.min(Math.max(positions[index]!, low), high));
  for (let index = 1; index < placed.length; index++) placed[index] = Math.max(placed[index]!, placed[index - 1]! + gap);
  for (let index = placed.length - 1; index >= 0; index--) placed[index] = Math.min(placed[index]!, index === placed.length - 1 ? high : placed[index + 1]! - gap);
  const result: number[] = [];
  order.forEach((original, index) => (result[original] = placed[index]!));

  return result;
}

/** The values whose label differs from the label of the value kept before them. */
export function dropRepeatedLabels(values: readonly number[], format: (value: number) => string): number[] {
  return values.filter((value, index) => index === 0 || format(value) !== format(values[index - 1]!));
}

/** Powers of ten inside a log domain; none when the domain reaches zero or below. */
export function decadesOf(low: number, high: number): number[] {
  const count = Math.floor(Math.log10(high)) - Math.ceil(Math.log10(low)) + 1;
  const first = Math.ceil(Math.log10(low));

  return [...Array(count > 0 ? count : 0).keys()].map((index) => DECADE ** (first + index));
}

export interface LabelMark {
  across: number;
  down: number;
  text: string;
}

export interface LabelSpot {
  across: number;
  down: number;
  anchor: "start" | "end";
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Spacing {
  offset: number;
  gap: number;
}

interface Obstacles {
  others: LabelMark[];
  placed: Box[];
}

const HALF = 2;
const CHAR_WIDTH = 6;
const LABEL_HEIGHT = 12;

const boxOf = ({ across, down, anchor }: LabelSpot, text: string): Box => {
  const width = text.length * CHAR_WIDTH;
  const left = anchor === "end" ? across - width : across;

  return { left, right: left + width, top: down - LABEL_HEIGHT / HALF, bottom: down + LABEL_HEIGHT / HALF };
};

const holds = (box: Box, point: LabelMark) => point.across >= box.left && point.across <= box.right && point.down >= box.top && point.down <= box.bottom;
const intersect = (first: Box, second: Box) => first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;

/** Right of its point, else left of it, else lower by `gap` and again right, then left; `wanted` holds each label's height. */
export function placeLabels(marks: readonly LabelMark[], wanted: readonly number[], spacing: Spacing): LabelSpot[] {
  const placed: Box[] = [];

  return marks.map((mark, index) => {
    const others = marks.filter((candidate) => candidate !== mark);
    const spot = clearSpot(mark, wanted[index]!, spacing, { others, placed });
    placed.push(boxOf(spot, mark.text));

    return spot;
  });
}

function clearSpot(mark: LabelMark, wanted: number, { offset, gap }: Spacing, { others, placed }: Obstacles): LabelSpot {
  for (let drop = 0; ; drop++) {
    const down = wanted + drop * gap;
    const candidates: LabelSpot[] = [
      { across: mark.across + offset, down, anchor: "start" },
      { across: mark.across - offset, down, anchor: "end" },
    ];
    const clear = candidates.find((spot) => {
      const box = boxOf(spot, mark.text);

      return !others.some((point) => holds(box, point)) && !placed.some((earlier) => intersect(box, earlier));
    });
    if (clear) return clear;
  }
}
