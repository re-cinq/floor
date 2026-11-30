// Geometry checks on a laid-out line: edges running through stations they do not connect, and over labels of other edges.
import type { Box, ElkLayout } from "./elk-layout";
import { edgeKeyOf } from "./metro/edge-key";

const STATION_MARGIN = 2;

type Station = ElkLayout["nodes"][number];
type Edge = ElkLayout["edges"][number];
type EdgePair = { edge: string; beside: string };
interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Lists each edge segment that crosses a station box other than the edge's own endpoints. */
export function linesThroughStations(layout: ElkLayout): { edge: string; station: string }[] {
  return layout.edges.flatMap((edge) => stationsCrossedBy(edge, layout.nodes).map((station) => ({ edge: edgeKeyOf(edge), station: station.id })));
}

/** Lists each edge whose path runs through the label box of another edge. */
export function linesOverLabels(layout: ElkLayout): { edge: string; label: string }[] {
  return layout.edges.flatMap((edge) => labelsCrossedBy(edge, layout.edges).map((labelled) => ({ edge: edgeKeyOf(edge), label: edgeKeyOf(labelled) })));
}

/** Lists each edge whose path runs through the title box of any node, its own endpoints included. */
export function linesThroughTitles(layout: ElkLayout): { edge: string; title: string }[] {
  return layout.edges.flatMap((edge) => titlesCrossedBy(edge, layout.nodes).map((titled) => ({ edge: edgeKeyOf(edge), title: titled.id })));
}

/** Lists each interior segment of an edge path, never the first or last, shorter than the minimum. */
export function tinyTurns(layout: ElkLayout, minimum: number): { edge: string; length: number }[] {
  return layout.edges.flatMap((edge) =>
    segmentsOf(edge)
      .slice(1, -1)
      .map(lengthOf)
      .filter((length) => length < minimum)
      .map((length) => ({ edge: edgeKeyOf(edge), length })),
  );
}

/** Lists each pair of different edges whose parallel stretches run closer than the minimum gap. */
export function linesAlongside(layout: ElkLayout, minGap: number): EdgePair[] {
  return layout.edges.flatMap((edge, index) => besideLaterEdges(edge, layout.edges.slice(index + 1), minGap));
}

/** The pairs of the edge with each later edge that runs alongside it. */
function besideLaterEdges(edge: Edge, laterEdges: Edge[], minGap: number): EdgePair[] {
  const neighbours = laterEdges.filter((later) => runsAlongside(segmentsOf(edge), segmentsOf(later), minGap));

  return neighbours.map((later) => ({ edge: edgeKeyOf(edge), beside: edgeKeyOf(later) }));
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
function segmentsOf({ d }: Edge): Bounds[] {
  const coordinates = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  const corners = Array.from({ length: coordinates.length / 2 }, (slot, index) => ({ across: coordinates[index * 2], down: coordinates[index * 2 + 1] }));

  return corners.slice(1).map((end, index) => {
    const start = corners[index];

    return { left: Math.min(start.across, end.across), right: Math.max(start.across, end.across), top: Math.min(start.down, end.down), bottom: Math.max(start.down, end.down) };
  });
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
