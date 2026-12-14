// What a placement keeps clear: the rooms no line may enter, and the boxes no label may sit on.
import type { Box as TitleBox } from "../layout.js";
import { boxOf, type BandStation } from "./band-station.js";
import type { Box } from "./box.js";
import { hopLabelRoomsOf } from "./hop-label-rooms.js";
import type { LineToDraw } from "./line-to-draw.js";
import { stopDrawnOf, stopRoomsOf, withStops } from "./stop-card.js";
import { stubWarningRoomsOf } from "./stub-warning-room.js";
import { titleRoomsOf } from "./title-box.js";

/** The rooms no line may enter: above each main hop, east of each stub, under each title and under each stop's circle. */
export function lineRoomsOf(stations: ReadonlyMap<string, BandStation>, { definition, labelSizes, stopIds, titleOffsets }: LineToDraw): Box[] {
  const drawn = withStops(stations, stopIds, stopDrawnOf);

  return [...hopLabelRoomsOf(definition, stations, labelSizes), ...stubWarningRoomsOf(stations.values()), ...titleRoomsOf(drawn.values(), titleOffsets), ...stopRoomsOf(stations, stopIds)];
}

/** The boxes no label may sit on: the drawn stations and their titles. */
export function labelBlockersOf(drawn: ReadonlyMap<string, BandStation>, titleOffsets: ReadonlyMap<string, TitleBox>): Box[] {
  return [...[...drawn.values()].map(boxOf), ...titleRoomsOf(drawn.values(), titleOffsets)];
}
