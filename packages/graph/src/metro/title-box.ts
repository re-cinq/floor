// Where each station's title sits on the drawing, shared by routing, labelling and the drawn nodes.
import type { Card } from "../cards.js";
import type { Box as TitleBox } from "../layout.js";
import type { BandStation } from "./band-station.js";
import type { Box } from "./box.js";

/** A title's box moved from its offset to the centre of its station. */
export function titleBoxOf({ x: centreX, y: centreY }: Pick<BandStation, "x" | "y">, offset: TitleBox): TitleBox {
  return { minX: centreX + offset.minX, minY: centreY + offset.minY, maxX: centreX + offset.maxX, maxY: centreY + offset.maxY };
}

/** The boxes of the titles of the stations that have one. */
export function titleRoomsOf(stations: Iterable<BandStation>, titleOffsets: ReadonlyMap<string, TitleBox>): Box[] {
  return [...stations].flatMap((station): Box[] => {
    const offset = titleOffsets.get(station.id);

    return offset ? [boxFrom(titleBoxOf(station, offset))] : [];
  });
}

/** The title box in the box form routing and labelling use. */
function boxFrom({ minX, minY, maxX, maxY }: TitleBox): Box {
  return { left: minX, top: minY, right: maxX, bottom: maxY };
}

/** The space between a card's bottom edge and its title below it. */
const TITLE_GAP = 5;

/** Each titled card's title box relative to its centre. */
export function titleOffsetsOf(cards: Card[]): Map<string, TitleBox> {
  return new Map(cards.flatMap(({ id, height, title }): [string, TitleBox][] => (title ? [[id, titleBelow(height, title)]] : [])));
}

/** A title box centred on its card, a fixed gap below the card's bottom edge. */
function titleBelow(cardHeight: number, { width, height }: NonNullable<Card["title"]>): TitleBox {
  const minY = cardHeight / 2 + TITLE_GAP;

  return { minX: -width / 2, minY, maxX: width / 2, maxY: minY + height };
}
