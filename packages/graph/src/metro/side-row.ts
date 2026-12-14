// Where the side stations sit: in a row under their band, centred on the main stations they join, clear of the drop to the next band and of each other.
import type { AssemblyLineDefinition } from "../assembly-line-definition.js";
import { cardSizeOf, placedAt, snapToGrid, tallestOf, type BandStation, type Bands, type CardSize } from "./band-station.js";
import { GRID } from "./grid-cell.js";
import { sideRowGap } from "./side-row-gap.js";
import { footprintRightOf } from "./stub-warning-room.js";

/** What placing the side rows needs: the line, the main stations already placed, the bands' main stations and tops, the card sizes, and the band of each side station. */
export interface SideRowsRequest {
  definition: AssemblyLineDefinition;
  placed: ReadonlyMap<string, BandStation>;
  bands: Bands;
  tops: readonly number[];
  sizes: ReadonlyMap<string, CardSize>;
  sideBands: ReadonlyMap<string, number>;
}

/** The ids of the side stations that sit under the band. */
export function sideIdsOf(sideBands: ReadonlyMap<string, number>, band: number): string[] {
  return [...sideBands].filter(([, sideBand]) => sideBand === band).map(([id]) => id);
}

/** Every side station placed: ideally under its neighbours, then off the drop to the next band, then apart from the other side cards of its row. */
export function placeSideRows(request: SideRowsRequest): BandStation[] {
  const { bands, placed, sideBands } = request;
  const ideal = [...sideBands].map(([id, band]) => placeSideStation(id, band, request));
  const clearOfDrops = ideal.map((station) => clearOfDrop(station, dropXOf(bands, placed, station.band)));

  return spaceSideCards(clearOfDrops, (band) => dropXOf(bands, placed, band));
}

/** A side station in its band's side row: a side row gap under the band's tallest main card, centred on the main stations it connects to. */
function placeSideStation(id: string, band: number, { definition, placed, bands, tops, sizes, sideBands }: SideRowsRequest): BandStation {
  const { width, height } = cardSizeOf(sizes, id);
  const mainBottom = tops[band] + tallestOf(bands[band], sizes);
  const neighbourXs = mainNeighbourXs(definition, placed, id);
  const bandXs = bands[band].map((mainId) => placedAt(placed, mainId).x);
  const meanX = mean(neighbourXs.length > 0 ? neighbourXs : bandXs);

  return { id, band, side: true, x: snapToGrid(meanX), y: snapToGrid(mainBottom + sideRowGap(definition, bands[band], sideIdsOf(sideBands, band)) + height / 2), width, height };
}

/** The space kept between a side card and the drop to the next band, in px. */
const DROP_CLEARANCE = 36;

/** The x of the drop from the band to the next: that of the band's last main station; none for the last band. */
function dropXOf(bands: Bands, placed: ReadonlyMap<string, BandStation>, band: number): number | undefined {
  if (band === bands.length - 1) return undefined;

  return placedAt(placed, bands[band][bands[band].length - 1]).x;
}

/** The side station moved off the drop when its card sits on it: west when centred west of the drop, east otherwise, a drop clearance clear. */
function clearOfDrop(station: BandStation, dropX: number | undefined): BandStation {
  if (dropX === undefined) return station;

  return isOnDrop(station, dropX) ? { ...station, x: clearX(station, dropX) } : station;
}

/** Whether the card sits within a drop clearance of the drop. */
function isOnDrop(station: BandStation, dropX: number): boolean {
  return station.x - station.width / 2 < dropX + DROP_CLEARANCE && station.x + station.width / 2 > dropX - DROP_CLEARANCE;
}

/** The centre x a drop clearance past the drop, on the side where the card's centre already lies, rounded away from the drop to the grid. */
function clearX(station: BandStation, dropX: number): number {
  return station.x < dropX ? snapDown(dropX - DROP_CLEARANCE - station.width / 2) : eastOfDrop(station, dropX);
}

/** The centre x a drop clearance east of the drop, rounded up to the grid. */
function eastOfDrop(station: BandStation, dropX: number): number {
  return snapUp(dropX + DROP_CLEARANCE + station.width / 2);
}

/** The grid point at or below a coordinate. */
function snapDown(value: number): number {
  return Math.floor(value / GRID) * GRID;
}

/** The grid point at or above a coordinate. */
function snapUp(value: number): number {
  return Math.ceil(value / GRID) * GRID;
}

/** The space between two side cards of one band's side row, in px. */
const SIDE_CARD_GAP = 96;

/** The side stations in order of ideal x, each moved east when needed to leave a side card gap after the previous card of its band's side row, and on east past its band's drop when that lands on it. */
function spaceSideCards(stations: readonly BandStation[], dropXOfBand: (band: number) => number | undefined): BandStation[] {
  return [...stations].sort((first, second) => first.x - second.x).reduce<BandStation[]>((spaced, station) => {
    const previous = spaced.filter((other) => other.band === station.band).at(-1);
    const earliestLeft = previous ? footprintRightOf(previous) + SIDE_CARD_GAP : -Infinity;

    const spacedX = Math.max(station.x, snapUp(earliestLeft + station.width / 2));
    const dropX = dropXOfBand(station.band);
    const isPushedOntoDrop = spacedX > station.x && dropX !== undefined && isOnDrop({ ...station, x: spacedX }, dropX);

    return [...spaced, { ...station, x: isPushedOntoDrop ? eastOfDrop(station, dropX) : spacedX }];
  }, []);
}

/** The x of each main station sharing an edge with the station, whichever way the edge runs. */
function mainNeighbourXs(definition: AssemblyLineDefinition, placed: ReadonlyMap<string, BandStation>, id: string): number[] {
  const neighbourIds = definition.edges.flatMap((edge) => (edge.from === id ? [edge.to] : edge.to === id ? [edge.from] : []));
  const mains = neighbourIds.map((neighbour) => placed.get(neighbour)).filter((station): station is BandStation => station !== undefined);

  return mains.map((station) => station.x);
}

/** The average of the values. */
function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
