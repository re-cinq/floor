// Where each station of the metro map sits when the main line snakes through bands.
import type { AssemblyLineDefinition } from "../assembly-line-definition.js";
import { edgeLabelOf } from "../cards.js";
import { enforce } from "../enforce.js";
import type { LabelSize } from "./line-labels.js";
import { edgeKeyOf, pairKeyOf } from "./edge-key.js";
import { forwardEdgeFrom } from "./main-path.js";
import { cardSizeOf, snapToGrid, tallestOf, type BandStation, type Bands, type CardSize } from "./band-station.js";
import { placeSideRows, sideIdsOf } from "./side-row.js";
import { labelRoomFor, sideRowGap } from "./side-row-gap.js";

/** What to place: the line, its main path in order, each card's size, how many bands, and the band of each side station. */
export interface BandRequest {
  definition: AssemblyLineDefinition;
  main: readonly string[];
  sizes: ReadonlyMap<string, CardSize>;
  bandCount: number;
  sideBands: ReadonlyMap<string, number>;
  labelSizes?: ReadonlyMap<string, LabelSize>;
}

/** The stations placed in snaking bands: the main path cut into `bandCount` bands, each side station in a row under the band `sideBands` names. */
export function placeBands({ definition, main, sizes, bandCount, sideBands, labelSizes }: BandRequest): Map<string, BandStation> {
  const mostBands = Math.max(1, main.length);
  enforce(Number.isInteger(bandCount) && bandCount >= 1 && bandCount <= mostBands, `A line of ${main.length} main stations needs from 1 to ${mostBands} bands, not ${bandCount}`);
  enforceSideBandsExist(sideBands, bandCount);
  enforceSideStationsOffMain(sideBands, main);

  const bands = splitEvenly(main, bandCount);
  const slots = slotsOf(bands);
  const columnXs = columnCentres(definition, slots, sizes, labelSizes);
  const tops = bandTops(definition, bands, sizes, sideBands);
  const centreYs = bands.map((ids, band) => tops[band] + tallestOf(ids, sizes) / 2);

  const placed = new Map(slots.map((slot) => [slot.id, placeStation(slot, columnXs, centreYs[slot.band], sizes)]));
  placeSideRows({ definition, placed, bands, tops, sizes, sideBands }).forEach((station) => placed.set(station.id, station));

  return placed;
}

/** Refuses a side station whose band is not below the band count. */
function enforceSideBandsExist(sideBands: ReadonlyMap<string, number>, bandCount: number): void {
  sideBands.forEach((band, id) => {
    enforce(Number.isInteger(band) && band >= 0 && band < bandCount, `Side station ${id} names band ${band}, but the line has bands 0 to ${bandCount - 1}`);
  });
}

/** Refuses a side station that is also a main station. */
function enforceSideStationsOffMain(sideBands: ReadonlyMap<string, number>, main: readonly string[]): void {
  [...sideBands.keys()].forEach((id) => {
    enforce(!main.includes(id), `Station ${id} is on the main line, so it cannot also sit in a side row`);
  });
}

/** The main path cut into `bandCount` bands of floor(n / bandCount) stations, the earlier bands taking the extra one each. */
export function splitEvenly(main: readonly string[], bandCount: number): string[][] {
  const base = Math.floor(main.length / bandCount);
  const extra = main.length % bandCount;

  return [...Array(bandCount).keys()].map((band) => {
    const first = band * base + Math.min(band, extra);

    return main.slice(first, first + base + (band < extra ? 1 : 0));
  });
}

/** The slots of every band: band 0 starts in column 0 running east, each next band starts in the column where the one above ended, odd bands running west. */
function slotsOf(bands: Bands): Slot[] {
  return bands.reduce<{ slots: Slot[]; start: number }>(
    ({ slots, start }, ids, band) => {
      const step = band % 2 === 0 ? 1 : -1;
      const bandSlots = ids.map((id, position) => ({ id, band, column: start + step * position }));

      return { slots: [...slots, ...bandSlots], start: start + step * (ids.length - 1) };
    },
    { slots: [], start: 0 },
  ).slots;
}

/** A main station's place in the snake: its band and its column. */
interface Slot {
  id: string;
  band: number;
  column: number;
}

/** The x of each column's centre: columns west to east, each as wide as its widest card and starting a column gap after the previous column's right edge. */
function columnCentres(definition: AssemblyLineDefinition, slots: readonly Slot[], sizes: ReadonlyMap<string, CardSize>, labelSizes?: ReadonlyMap<string, LabelSize>): number[] {
  const gaps = columnGaps(definition, slots, labelSizes);
  const placed = columnWidths(slots, sizes).reduce<{ left: number; centres: number[] }>(
    ({ left, centres }, width, column) => ({ left: left + width + (gaps.get(column) ?? 0), centres: [...centres, left + width / 2] }),
    { left: 0, centres: [] },
  );

  return placed.centres;
}

/** The width of each column: its widest card, in any band. */
function columnWidths(slots: readonly Slot[], sizes: ReadonlyMap<string, CardSize>): number[] {
  const widths: number[] = [];
  slots.forEach(({ id, column }) => {
    widths[column] = Math.max(widths[column] ?? 0, cardSizeOf(sizes, id).width);
  });

  return widths;
}

/** The gap after each column: the largest gap any hop within a band needs between that column and the next, whichever way the band runs. */
function columnGaps(definition: AssemblyLineDefinition, slots: readonly Slot[], labelSizes?: ReadonlyMap<string, LabelSize>): Map<number, number> {
  const gaps = new Map<number, number>();
  slots.slice(1).forEach((slot, index) => {
    const previous = slots[index];
    if (previous.band !== slot.band) return;
    const column = Math.min(previous.column, slot.column);
    gaps.set(column, Math.max(gaps.get(column) ?? 0, hopGapAfter(definition, previous.id, labelSizes)));
  });

  return gaps;
}

/** The top of each band's cards: the first at 0, each next a band gap below the one before, its side row included; the band gap widens when a label on lines bundled between a side station and a main station of the next band needs it. */
function bandTops(definition: AssemblyLineDefinition, bands: Bands, sizes: ReadonlyMap<string, CardSize>, sideBands: ReadonlyMap<string, number>): number[] {
  const heights = bands.map((ids, band) => {
    const sideIds = sideIdsOf(sideBands, band);

    return bandHeight(ids, tallestOf(sideIds, sizes), sizes, sideRowGap(definition, ids, sideIds));
  });
  const gapBelow = (band: number): number => sideRowGap(definition, bands[band + 1] ?? [], sideIdsOf(sideBands, band));
  const tops = heights.reduce<number[]>((stacked, height, band) => [...stacked, stacked[band] + height + gapBelow(band)], [0]);

  return tops.slice(0, bands.length);
}

/** The height of a band from its cards' top to its lowest card: the tallest main card, plus the side row gap and the tallest side card when it has a side row. */
function bandHeight(ids: readonly string[], sideHeight: number, sizes: ReadonlyMap<string, CardSize>, sideRowGapPx: number): number {
  const mainHeight = tallestOf(ids, sizes);

  return sideHeight > 0 ? mainHeight + sideRowGapPx + sideHeight : mainHeight;
}

/** The gap after a main station that is followed by another: the widest label among all lines joining it and the next main station in either direction, loop-limited ones included, plus air, rounded up to the grid. */
function hopGapAfter(definition: AssemblyLineDefinition, id: string, labelSizes?: ReadonlyMap<string, LabelSize>): number {
  const hop = forwardEdgeFrom(definition, id);
  enforce(hop, `Main station ${id} has no hop to the next main station`);

  const joining = definition.edges.filter((edge) => pairKeyOf(edge) === pairKeyOf(hop));

  return Math.max(...joining.map((edge) => labelRoomFor((labelSizes?.get(edgeKeyOf(edge)) ?? edgeLabelOf(edge)).width)));
}

/** A main station at its column's x, centred on its band's centre y. */
function placeStation({ id, band, column }: Slot, columnXs: readonly number[], centreY: number, sizes: ReadonlyMap<string, CardSize>): BandStation {
  const { width, height } = cardSizeOf(sizes, id);

  return { id, band, side: false, x: snapToGrid(columnXs[column]), y: snapToGrid(centreY), width, height };
}
