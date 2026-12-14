// Geometry checks on a laid-out line: edges running through stations they do not connect, and over labels of other edges.
import type { Box, GraphLayout } from "./layout.js";
import { edgeKeyOf } from "./metro/edge-key.js";

const STATION_MARGIN = 2;

type Station = GraphLayout["nodes"][number];
type Edge = GraphLayout["edges"][number];
type EdgePair = { edge: string; beside: string };
type CrossingPair = { edge: string; crosses: string };
/** An edge with its path's stretches, parsed once. */
type RoutedEdge = { edge: Edge; stretches: Bounds[] };
type TurnExcess = { edge: string; extra: number };
/** A point, or a move or step between two points, on the drawing. */
type Vector = { across: number; down: number };
interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Lists each edge segment that crosses a station box other than the edge's own endpoints. */
export function linesThroughStations(layout: GraphLayout): { edge: string; station: string }[] {
  return layout.edges.flatMap((edge) => stationsCrossedBy(edge, layout.nodes).map((station) => ({ edge: edgeKeyOf(edge), station: station.id })));
}

/** Lists each edge whose path runs through the label box of another edge. */
export function linesOverLabels(layout: GraphLayout): { edge: string; label: string }[] {
  return layout.edges.flatMap((edge) => labelsCrossedBy(edge, layout.edges).map((labelled) => ({ edge: edgeKeyOf(edge), label: edgeKeyOf(labelled) })));
}

/** Lists each edge whose path runs through the title box of any node, its own endpoints included. */
export function linesThroughTitles(layout: GraphLayout): { edge: string; title: string }[] {
  return layout.edges.flatMap((edge) => titlesCrossedBy(edge, layout.nodes).map((titled) => ({ edge: edgeKeyOf(edge), title: titled.id })));
}

/** Lists each interior segment of an edge path, never the first or last, shorter than the minimum. */
export function tinyTurns(layout: GraphLayout, minimum: number): { edge: string; length: number }[] {
  return layout.edges.flatMap((edge) =>
    segmentsOf(edge)
      .slice(1, -1)
      .map(lengthOf)
      .filter((length) => length < minimum)
      .map((length) => ({ edge: edgeKeyOf(edge), length })),
  );
}

/** Lists each pair of different edges whose parallel stretches run closer than the minimum gap. */
export function linesAlongside(layout: GraphLayout, minGap: number): EdgePair[] {
  const routed = routedEdgesOf(layout.edges, segmentsOf);

  return routed.flatMap((one, index) => besideLaterEdges(one, routed.slice(index + 1), minGap));
}

/** Lists each point where two different edges' orthogonal paths cross; the edge is the earlier one in the layout, crosses the later one. */
export function crossingsOf(layout: GraphLayout): CrossingPair[] {
  const routed = routedEdgesOf(layout.edges, mergedStretchesOf);

  return routed.flatMap((one, index) => crossedLaterEdges(one, routed.slice(index + 1)));
}

/** Lists each edge whose orthogonal path turns more often than the fewest an orthogonal path needs between its ends. */
export function uselessTurnsOf(layout: GraphLayout): TurnExcess[] {
  return layout.edges.flatMap((edge) => {
    const corners = turningCornersOf(cornersOf(edge));
    if (corners.length < 2) return [];
    const extra = corners.length - 2 - fewestTurnsBetween(corners);

    return extra > 0 ? [{ edge: edgeKeyOf(edge), extra }] : [];
  });
}

/** Lists the key of each edge whose path is more than one straight segment. */
export function bentEdgesOf(layout: GraphLayout): string[] {
  const bent = layout.edges.filter(isBent);

  return bent.map(edgeKeyOf);
}

/** Whether the edge's path is more than one straight segment. */
function isBent(edge: Edge): boolean {
  return turningCornersOf(cornersOf(edge)).length > 2;
}

/** The path's ends and the corners where it changes direction; repeated points and straight-on midpoints are not turns. */
function turningCornersOf(corners: Vector[]): Vector[] {
  const distinct = corners.filter(
    (corner, index) => index === 0 || corner.across !== corners[index - 1].across || corner.down !== corners[index - 1].down,
  );

  return distinct.filter((corner, index) => {
    const isEnd = index === 0 || index === distinct.length - 1;
    if (isEnd) return true;
    const arriving = stepBetween(distinct[index - 1], corner);
    const leaving = stepBetween(corner, distinct[index + 1]);

    return arriving.across !== leaving.across || arriving.down !== leaving.down;
  });
}

/** The fewest turns a path needs to leave along its first move and arrive along its last. */
function fewestTurnsBetween(corners: Vector[]): number {
  const first = corners[0];
  const last = corners[corners.length - 1];
  const leave = stepBetween(first, corners[1]);
  const arrive = stepBetween(corners[corners.length - 2], last);
  const offset = { across: last.across - first.across, down: last.down - first.down };
  const alignment = alongStep(leave, arrive);

  const reachSideways = alongStep(offset, { across: leave.down, down: leave.across });

  if (alignment < 0) return reachSideways === 0 ? 4 : 2;

  const reachAlongLeave = alongStep(offset, leave);

  if (alignment === 0) return fewestTurnsToPerpendicular(reachAlongLeave, alongStep(offset, arrive));

  if (reachAlongLeave <= 0) return 4;

  return reachSideways === 0 ? 0 : 2;
}

/** One turn when both the first and the last move head toward the end, else three. */
function fewestTurnsToPerpendicular(reachAlongLeave: number, reachAlongArrive: number): number {
  return reachAlongLeave > 0 && reachAlongArrive > 0 ? 1 : 3;
}

/** The direction, as -1, 0 or 1 along each axis, of the move from one point to another. */
function stepBetween(from: Vector, to: Vector): Vector {
  return { across: Math.sign(to.across - from.across), down: Math.sign(to.down - from.down) };
}

/** How far the vector reaches in the direction of the step; negative when it points away. */
function alongStep(vector: Vector, step: Vector): number {
  return vector.across * step.across + vector.down * step.down;
}

/** One pair per point where the edge crosses a later edge. */
function crossedLaterEdges(one: RoutedEdge, laterEdges: RoutedEdge[]): CrossingPair[] {
  return laterEdges.flatMap((later) =>
    Array.from({ length: crossingPointsBetween(one.stretches, later.stretches) }, () => ({ edge: edgeKeyOf(one.edge), crosses: edgeKeyOf(later.edge) })),
  );
}

/** Each edge paired with its stretches, so a pairwise check parses every path once. */
function routedEdgesOf(edges: Edge[], stretchesOf: (edge: Edge) => Bounds[]): RoutedEdge[] {
  return edges.map((edge) => ({ edge, stretches: stretchesOf(edge) }));
}

/** One bounding box per turn-to-turn stretch, straight-on midpoints folded away. */
function mergedStretchesOf(edge: Edge): Bounds[] {
  return stretchesBetween(turningCornersOf(cornersOf(edge)));
}

/** Counts the horizontal stretches of either path that run strictly through a vertical stretch of the other. */
function crossingPointsBetween(first: Bounds[], second: Bounds[]): number {
  return flatCrossingsOfUpright(first, second) + flatCrossingsOfUpright(second, first);
}

/** Counts the flat and upright stretch pairs that cross. */
function flatCrossingsOfUpright(flats: Bounds[], uprights: Bounds[]): number {
  return flats.flatMap((flat) => uprights.filter((upright) => horizontalCrossesVertical(flat, upright))).length;
}

/** A flat stretch whose span holds the upright stretch's column strictly inside, at a height strictly inside the upright's span. */
function horizontalCrossesVertical(flat: Bounds, upright: Bounds): boolean {
  return isHorizontal(flat) && flat.left < upright.left && upright.left < flat.right && upright.top < flat.top && flat.top < upright.bottom;
}

/** The pairs of the edge with each later edge that runs alongside it. */
function besideLaterEdges(one: RoutedEdge, laterEdges: RoutedEdge[], minGap: number): EdgePair[] {
  const neighbours = laterEdges.filter((later) => runsAlongside(one.stretches, later.stretches, minGap));

  return neighbours.map((later) => ({ edge: edgeKeyOf(one.edge), beside: edgeKeyOf(later.edge) }));
}

/** True when a horizontal or a vertical stretch of one path runs closer than the gap to a parallel stretch of the other, over a shared span. */
function runsAlongside(first: Bounds[], second: Bounds[], minGap: number): boolean {
  return first.some((one) => second.some((other) => horizontalAlongside(one, other, minGap) || horizontalAlongside(transposed(one), transposed(other), minGap)));
}

/** Two flat stretches whose heights differ by less than the gap while their spans overlap; a zero-length point never overlaps. */
function horizontalAlongside(one: Bounds, other: Bounds, minGap: number): boolean {
  return isHorizontal(one) && isHorizontal(other) && Math.abs(one.top - other.top) < minGap && one.left < other.right && other.left < one.right;
}

/** The box mirrored across the diagonal, so a vertical stretch reads as a horizontal one. */
function transposed(box: Bounds): Bounds {
  return { left: box.top, right: box.bottom, top: box.left, bottom: box.right };
}

/** A stretch with no height, running left to right. */
function isHorizontal(box: Bounds): boolean {
  return box.top === box.bottom;
}

/** Paths are axis-aligned, so one of the two spans is always zero. */
function lengthOf(segment: Bounds): number {
  return segment.right - segment.left + (segment.bottom - segment.top);
}

/** The other edges whose label box the edge's path runs through; an edge never counts against its own label. */
function labelsCrossedBy(edge: Edge, edges: Edge[]): Edge[] {
  const segments = segmentsOf(edge);
  const others = edges.filter((other) => other !== edge);

  return others.filter((other) => segments.some((segment) => overlaps(segment, labelBoxOf(other))));
}

/** The stations whose title box the edge's path runs through. */
function titlesCrossedBy(edge: Edge, stations: Station[]): Station[] {
  const segments = segmentsOf(edge);
  const titles = stations.flatMap((station) => (station.titleBox ? [{ station, bounds: boundsOf(station.titleBox) }] : []));

  return titles.filter(({ bounds }) => segments.some((segment) => overlaps(segment, bounds))).map(({ station }) => station);
}

/** The stations, other than the edge's own endpoints, whose box the edge's path runs through. */
function stationsCrossedBy(edge: Edge, stations: Station[]): Station[] {
  const segments = segmentsOf(edge);
  const others = stations.filter((station) => station.id !== edge.from && station.id !== edge.to);

  return others.filter((station) => segments.some((segment) => overlaps(segment, stationBoxOf(station))));
}

/** One bounding box per straight stretch of the edge's path. */
function segmentsOf(edge: Edge): Bounds[] {
  return stretchesBetween(cornersOf(edge));
}

/** One bounding box per stretch between consecutive corners. */
function stretchesBetween(corners: Vector[]): Bounds[] {
  return corners.slice(1).map((end, index) => {
    const start = corners[index];

    return { left: Math.min(start.across, end.across), right: Math.max(start.across, end.across), top: Math.min(start.down, end.down), bottom: Math.max(start.down, end.down) };
  });
}

/** The points an edge's path passes through, in order. */
function cornersOf({ d }: Edge): Vector[] {
  const coordinates = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

  return Array.from({ length: coordinates.length / 2 }, (slot, index) => ({ across: coordinates[index * 2], down: coordinates[index * 2 + 1] }));
}

function labelBoxOf({ labelBox }: Edge): Bounds {
  return boundsOf(labelBox);
}

function boundsOf({ minX, maxX, minY, maxY }: Box): Bounds {
  return { left: minX, right: maxX, top: minY, bottom: maxY };
}

/** The station box shrunk by a margin, so a path grazing the border does not count as crossing. */
function stationBoxOf(station: Station): Bounds {
  const halfWidth = station.width / 2 - STATION_MARGIN;
  const halfHeight = station.height / 2 - STATION_MARGIN;

  return { left: station.x - halfWidth, right: station.x + halfWidth, top: station.y - halfHeight, bottom: station.y + halfHeight };
}

function overlaps(first: Bounds, second: Bounds): boolean {
  return first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top;
}
