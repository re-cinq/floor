// A stop on the metro map: routed as its circle, drawn so the circle sits where the lines meet it.
import { STOP_PORT_Y } from "../cards.js";
import { boxOf, placedAt, snapToGrid, type BandStation } from "./band-station.js";
import type { Box } from "./box.js";

const CIRCLE_DIAMETER = 24;

/** The stations with the stops among them changed. */
export function withStops(stations: ReadonlyMap<string, BandStation>, stopIds: ReadonlySet<string>, change: (stop: BandStation) => BandStation): Map<string, BandStation> {
  return new Map([...stations].map(([id, station]): [string, BandStation] => [id, stopIds.has(id) ? change(station) : station]));
}

/** The card a stop is routed as: as wide as the stop, as tall as its circle, centred on the circle. */
export function stopCardOf(stop: BandStation): BandStation {
  return { ...stop, y: circleCentreOf(stop), height: CIRCLE_DIAMETER };
}

/** The stop moved so its circle sits at the centre of its routing card. */
export function stopDrawnOf(stop: BandStation): BandStation {
  return { ...stop, y: circleCentreOf(stop) + stop.height / 2 - STOP_PORT_Y };
}

/** The rooms under the circles of the stops, where no line enters. */
export function stopRoomsOf(stations: ReadonlyMap<string, BandStation>, stopIds: ReadonlySet<string>): Box[] {
  return [...stopIds].map((id) => {
    const drawn = boxOf(stopDrawnOf(placedAt(stations, id)));

    return { ...drawn, top: drawn.top + STOP_PORT_Y };
  });
}

/** The height of the stop's circle centre: the placed centre line, so main hops stay straight. */
function circleCentreOf({ y: centreY }: BandStation): number {
  return snapToGrid(centreY);
}
