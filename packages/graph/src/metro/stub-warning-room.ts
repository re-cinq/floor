// The room east of a target stub station that the view's warning text needs.
import { isTargetStubId } from "../cards.js";
import { boxOf, type BandStation } from "./band-station.js";
import type { Box } from "./box.js";

/** The space between a stub's centre and its warning text, in px. */
const WARNING_GAP = 8;
/** The width of the warning text, in px. */
const WARNING_WIDTH = 144;
/** The height of the warning text, in px. */
const WARNING_HEIGHT = 16;

/** The warning room of each target stub among the stations, east of its centre. */
export function stubWarningRoomsOf(stations: Iterable<BandStation>): Box[] {
  return [...stations].filter(isTargetStub).map(warningRoomOf);
}

/** The x where the station's footprint ends: its card's right edge, or its warning room's when it is a stub. */
export function footprintRightOf(station: BandStation): number {
  const cardRight = boxOf(station).right;

  return isTargetStub(station) ? Math.max(cardRight, warningRoomOf(station).right) : cardRight;
}

/** Whether the station is the stub standing for a line's undeclared target. */
function isTargetStub({ id }: BandStation): boolean {
  return isTargetStubId(id);
}

/** The box east of the stub's centre where its warning text goes. */
function warningRoomOf({ x: centreX, y: centreY }: BandStation): Box {
  return { left: centreX + WARNING_GAP, top: centreY, right: centreX + WARNING_GAP + WARNING_WIDTH, bottom: centreY + WARNING_HEIGHT };
}
