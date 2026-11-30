// Joins a wrapped line's laid-out rows and edge parts back into one flat-looking graph in the line's own coordinates.
import type { ElkEdgeSection, ElkExtendedEdge, ElkLabel, ElkNode, ElkPoint } from "elkjs/lib/elk-api";
import { betweenPartId, inPartId, outPartId } from "./elk-snake-graph";

interface PlacedEdge {
  edge: ElkExtendedEdge;
  origin: ElkPoint;
}

/** The laid-out snake as one graph: children and edge paths in absolute coordinates, one edge per key, with its label. */
export function unwrapSnake(snake: ElkNode, edgeKeys: string[]): ElkNode {
  const rows = snake.children ?? [];
  const placed = new Map([...(snake.edges ?? []).map((edge) => placedOn(edge, snake)), ...rows.flatMap((row) => (row.edges ?? []).map((edge) => placedOn(edge, row)))]);

  return { ...snake, children: rows.flatMap(movedChildrenOf), edges: edgeKeys.map((key) => joinedEdgeOf(key, placed)) };
}

function placedOn(edge: ElkExtendedEdge, container: ElkNode): [string, PlacedEdge] {
  return [edge.id, { edge, origin: originOf(container) }];
}

function movedChildrenOf(row: ElkNode): ElkNode[] {
  return (row.children ?? []).map((child) => movedBy(child, originOf(row)));
}

function originOf({ x: left = 0, y: top = 0 }: ElkNode): ElkPoint {
  return { x: left, y: top };
}

function movedBy<Placed extends { x?: number; y?: number }>(placed: Placed, origin: ElkPoint): Placed {
  return { ...placed, x: (placed.x ?? 0) + origin.x, y: (placed.y ?? 0) + origin.y };
}

function joinedEdgeOf(key: string, placed: Map<string, PlacedEdge>): ElkExtendedEdge {
  const parts = [key, outPartId(key), betweenPartId(key), inPartId(key)].flatMap((id) => placed.get(id) ?? []);
  const [startPoint, ...rest] = withoutStraightMiddles(withoutRepeats(parts.flatMap(pointsOf)));
  const endPoint = rest.pop() ?? startPoint;
  const section: ElkEdgeSection = { id: key, startPoint, bendPoints: rest, endPoint };

  return { id: key, sources: [], targets: [], sections: [section], labels: parts.flatMap(labelOf).slice(0, 1) };
}

function pointsOf({ edge, origin }: PlacedEdge): ElkPoint[] {
  const sections = edge.sections ?? [];

  return sections.flatMap(({ startPoint, bendPoints = [], endPoint }) => [startPoint, ...bendPoints, endPoint]).map((point) => movedBy(point, origin));
}

function labelOf({ edge, origin }: PlacedEdge): ElkLabel[] {
  return (edge.labels ?? []).map((label) => movedBy(label, origin));
}

function withoutRepeats(points: ElkPoint[]): ElkPoint[] {
  return points.filter((point, index) => index === 0 || !isNear(point.x, points[index - 1].x) || !isNear(point.y, points[index - 1].y));
}

function withoutStraightMiddles(points: ElkPoint[]): ElkPoint[] {
  return points.filter((point, index) => index === 0 || index === points.length - 1 || !isStraightRun(points[index - 1], point, points[index + 1]));
}

function isStraightRun(before: ElkPoint, point: ElkPoint, after: ElkPoint): boolean {
  const sameColumn = isNear(before.x, point.x) && isNear(point.x, after.x);
  const sameRow = isNear(before.y, point.y) && isNear(point.y, after.y);

  return sameColumn || sameRow;
}

function isNear(first: number, second: number): boolean {
  return Math.abs(first - second) < 0.01;
}
