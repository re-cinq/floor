// What a placed station is on the metro map and the cards it is placed from.
import { enforce } from "../enforce.js";
import type { Box } from "./box.js";
import { GRID } from "./grid-cell.js";

/** A card's size on the drawing. */
export interface CardSize {
  width: number;
  height: number;
}

/** A placed station: its band, whether it sits in the band's side row, and its card's centre and size. */
export interface BandStation {
  id: string;
  band: number;
  side: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The main stations of each band, in path order. */
export type Bands = readonly (readonly string[])[];

/** The box a station's card covers. */
export function boxOf({ x: centreX, y: centreY, width, height }: BandStation): Box {
  return { left: centreX - width / 2, top: centreY - height / 2, right: centreX + width / 2, bottom: centreY + height / 2 };
}

/** The placed station with the id, refused when it is not placed yet. */
export function placedAt(placed: ReadonlyMap<string, BandStation>, id: string): BandStation {
  const station = placed.get(id);
  enforce(station, `Station ${id} is not placed yet`);

  return station;
}

/** The card size of a station, refused when the station has none. */
export function cardSizeOf(sizes: ReadonlyMap<string, CardSize>, id: string): CardSize {
  const size = sizes.get(id);
  enforce(size, `Station ${id} has no card size`);
  enforce(isDrawableLength(size.width) && isDrawableLength(size.height), `Station ${id} has a card of ${size.width} × ${size.height}; width and height must be positive and finite`);

  return size;
}

/** The height of the tallest card among the stations; 0 when there are none. */
export function tallestOf(ids: readonly string[], sizes: ReadonlyMap<string, CardSize>): number {
  return Math.max(0, ...ids.map((id) => cardSizeOf(sizes, id).height));
}

/** The grid point nearest a coordinate. */
export function snapToGrid(value: number): number {
  return Math.round(value / GRID) * GRID;
}

/** Whether a card dimension can be drawn: finite and above zero. */
function isDrawableLength(length: number): boolean {
  return Number.isFinite(length) && length > 0;
}
