import type { Point } from "./box.js";
import type { Grid } from "./grid-cell.js";
import { crossingKeysOf } from "./line-tracks.js";

/** A drawn line as the points it passes through. */
interface Drawn { points: Point[] }

/** A drawn line remembering its place in the request order. */
type Indexed = Drawn & { index: number };

/** The lines after each crossing line got one try at being routed again, kept when that leaves fewer crossings in total. */
export function withFewerCrossings<Line extends Indexed>(grid: Grid, routed: Line[], reroute: (others: Line[], index: number) => Line): Line[] {
  const cells = rememberedPerLine(grid);
  const crossing = [...new Set(crossingPairsOf(cells, routed).flat().map(({ index }) => index))];

  return crossing.reduce((current, index) => reroutedWithFewerCrossings(cells, current, index, reroute) ?? current, routed);
}

/** The lines with the one at this index routed again around all the others, or undefined when that does not leave fewer crossings. */
function reroutedWithFewerCrossings<Line extends Indexed>(cells: LineCells, current: Line[], index: number, reroute: (others: Line[], index: number) => Line): Line[] | undefined {
  const others = current.filter((other) => other.index !== index);
  const previous = current.find((other) => other.index === index);
  const rerouted = reroute(others, index);
  const crossingsWithOthers = (line: Drawn): number => others.reduce((sum, other) => sum + crossingsBetween(cells, line, other), 0);

  return previous && crossingsWithOthers(rerouted) < crossingsWithOthers(previous) ? [...others, rerouted] : undefined;
}

/** Each pair of lines that cross anywhere, once, the earlier line first. */
function crossingPairsOf<Line extends Drawn>(cells: LineCells, lines: readonly Line[]): [Line, Line][] {
  return lines.flatMap((first, index) => lines.slice(index + 1).filter((second) => crossingsBetween(cells, first, second) > 0).map((second): [Line, Line] => [first, second]));
}

/** How many cells of the first line are crossed by the second, which runs along the other axis there. */
function crossingsBetween(cells: LineCells, first: Drawn, second: Drawn): number {
  const { keySet } = cells(second);
  const { keys } = cells(first);

  return keys.filter((key) => keySet.has(key ^ 1)).length;
}

/** The cells a drawn line passes, keyed by the axis it runs along there, as a list and as a set. */
interface CellKeys { keys: number[]; keySet: Set<number> }

/** The cell keys of a drawn line. */
type LineCells = (line: Drawn) => CellKeys;

/** The cell keys of each drawn line, worked out once: the same lines meet again in every pair and every comparison. */
function rememberedPerLine(grid: Grid): LineCells {
  const known = new WeakMap<Drawn, CellKeys>();

  return (line) => {
    const cached = known.get(line);

    if (cached) return cached;

    const keys = crossingKeysOf(line.points, grid);
    const cellKeys = { keys, keySet: new Set(keys) };

    known.set(line, cellKeys);

    return cellKeys;
  };
}
