// Boxes and paths of a metro layout as the metro layout tests measure them.
import { isTargetStubId } from "./cards";
import type { Box, GraphLayout, LaidOutNode } from "./layout";
import { edgeKeyOf } from "./metro/edge-key";

/** The box a card covers. */
export function cardOf(node: LaidOutNode): Box {
  return { minX: node.x - node.width / 2, minY: node.y - node.height / 2, maxX: node.x + node.width / 2, maxY: node.y + node.height / 2 };
}

/** Whether the two boxes share more than a border. */
export function isOverlapping(first: Box, second: Box): boolean {
  return first.minX < second.maxX && second.minX < first.maxX && first.minY < second.maxY && second.minY < first.maxY;
}

/** The points an edge's path passes through. */
export function pointsOf(path: string): { x: number; y: number }[] {
  return [...path.matchAll(/[ML]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)].map(([, across, down]) => ({ x: Number(across), y: Number(down) }));
}

/** Whether any stretch of the path runs through the box. */
export function isCrossing(path: string, box: Box): boolean {
  const points = pointsOf(path);

  return points.slice(1).some((to, index) => {
    const from = points[index];

    return isOverlapping({ minX: Math.min(from.x, to.x), minY: Math.min(from.y, to.y), maxX: Math.max(from.x, to.x), maxY: Math.max(from.y, to.y) }, box);
  });
}

/** The keys of the lines the layout draws, in order. */
export function drawnKeysOf({ edges }: GraphLayout): string[] {
  return edges.filter(({ d }) => d !== "").map(edgeKeyOf).sort();
}

/** Whether the node is the stub standing for an undeclared target. */
export function isTargetStub({ id }: LaidOutNode): boolean {
  return isTargetStubId(id);
}
