// Turns placed stations, routed hops and label spots into the layout the drawing shows.
import type { DefinitionEdge } from "../assembly-line-definition.js";
import { centreOf, type Box as TitleBox, type GraphLayout, type LaidOutEdge, type LaidOutNode } from "../layout.js";
import { boxOf, type BandStation } from "./band-station.js";
import { boundsOf, type Box, type Point } from "./box.js";
import type { EdgeKind } from "./edge-kinds.js";
import type { RoutedLine } from "./grid-router.js";
import type { LabelSpot } from "./line-labels.js";
import { stubWarningRoomsOf } from "./stub-warning-room.js";
import { titleBoxOf, titleRoomsOf } from "./title-box.js";

/** A hop with the grid line routed for it, and the stations it was routed between (stubs for undeclared ends). */
export interface RoutedHop {
  readonly edge: DefinitionEdge;
  readonly ends: Pick<DefinitionEdge, "from" | "to">;
  readonly kind: EdgeKind;
  readonly line: RoutedLine;
}

/** The space kept clear around the drawing, in pixels. */
const MARGIN = 16;

/** The drawing moved so its least x and y are the margin, with the content box closing a margin past its greatest. */
export function drawingLayoutOf(stations: readonly BandStation[], hops: readonly RoutedHop[], labelSpots: readonly LabelSpot[], titleOffsets: ReadonlyMap<string, TitleBox>): GraphLayout {
  const drawn = boundsOf([...stations.map(boxOf), ...titleRoomsOf(stations, titleOffsets), ...stubWarningRoomsOf(stations), ...hops.flatMap(({ line }) => line.points.map(boxAt)), ...labelSpots.map(({ box }) => box)]);
  const shift = { x: MARGIN - drawn.left, y: MARGIN - drawn.top };
  const movedHops = hops.map(({ edge, ends, kind, line }): RoutedHop => ({ edge, ends, kind, line: { key: line.key, points: line.points.map((point) => movedBy(point, shift)) } }));

  return {
    nodes: stations.map((station) => nodeOf({ ...station, ...movedBy(station, shift) }, portsOf(station.id, movedHops), titleOffsets.get(station.id))),
    edges: movedHops.map((hop, index) => edgeOf(hop, movedSpotOf(labelSpots[index], shift))),
    contentBox: { minX: 0, minY: 0, maxX: drawn.right + shift.x + MARGIN, maxY: drawn.bottom + shift.y + MARGIN },
  };
}

/** The empty box at a point. */
function boxAt(point: Point): Box {
  return { left: point.x, top: point.y, right: point.x, bottom: point.y };
}

/** The point moved by the shift. */
function movedBy(point: Point, shift: Point): Point {
  return { x: point.x + shift.x, y: point.y + shift.y };
}

/** The label spot moved by the shift. */
function movedSpotOf({ box, upright }: LabelSpot, shift: Point): LabelSpot {
  const { x: left, y: top } = movedBy({ x: box.left, y: box.top }, shift);
  const { x: right, y: bottom } = movedBy({ x: box.right, y: box.bottom }, shift);

  return { box: { left, top, right, bottom }, upright };
}

/** A station as the drawing's node. */
function nodeOf({ id, x: centreX, y: centreY, width, height }: BandStation, ports: LaidOutNode["ports"], offset?: TitleBox): LaidOutNode {
  const titleBox = offset && titleBoxOf({ x: centreX, y: centreY }, offset);

  return { id, x: centreX, y: centreY, width, height, ports, ...(titleBox && { titleBox }) };
}

type Port = LaidOutNode["ports"][number];

/** The ports of a station: where each hop leaves it or arrives at it, in the order of the hops. */
function portsOf(station: string, hops: readonly RoutedHop[]): Port[] {
  return hops.flatMap(({ ends, line: { key, points } }): Port[] => [
    ...(ends.from === station ? [{ edge: key, side: "out", ...points[0] } satisfies Port] : []),
    ...(ends.to === station ? [{ edge: key, side: "in", ...points[points.length - 1] } satisfies Port] : []),
  ]);
}

/** A hop as the drawing's edge, its path the routed points. */
function edgeOf({ edge: { from, to, on }, kind, line: { points } }: RoutedHop, { box: label, upright }: LabelSpot): LaidOutEdge {
  const d = points.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const labelBox = { minX: label.left, minY: label.top, maxX: label.right, maxY: label.bottom };

  return { from, to, on, kind, d, mid: { ...centreOf(labelBox), vertical: upright }, labelBox };
}
