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
