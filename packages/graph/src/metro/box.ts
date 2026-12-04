/** A point on the map, in pixels. */
export interface Point { x: number; y: number }
/** A rectangle on the map, in pixels. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** The smallest box around all the boxes. */
export function boundsOf(boxes: readonly Box[]): Box {
  return {
    left: Math.min(...boxes.map((box) => box.left)),
    top: Math.min(...boxes.map((box) => box.top)),
    right: Math.max(...boxes.map((box) => box.right)),
    bottom: Math.max(...boxes.map((box) => box.bottom)),
  };
}

/** The box grown by the margin on every side. */
export function grow(box: Box, margin: number): Box {
  return { left: box.left - margin, top: box.top - margin, right: box.right + margin, bottom: box.bottom + margin };
}

/** Whether the point lies on or inside the box. */
export function isWithin(box: Box, point: Point): boolean {
  return point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;
}

/** Whether the point lies inside the box and not on its border. */
export function isStrictlyInside(box: Box, point: Point): boolean {
  return point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom;
}

/** Whether two boxes share area; boxes that only meet at an edge do not. */
export function overlaps(first: Box, second: Box): boolean {
  return first.left < second.right && second.left < first.right && first.top < second.bottom && second.top < first.bottom;
}

/** Whether two boxes have the same edges, even when they are separate objects. */
export function sameBox(first: Box, second: Box): boolean {
  return first.left === second.left && first.top === second.top && first.right === second.right && first.bottom === second.bottom;
}

/** The horizontal middle of a box. */
export function centreLeft(box: Box): number {
  return (box.left + box.right) / 2;
}

/** The vertical middle of a box. */
export function centreTop(box: Box): number {
  return (box.top + box.bottom) / 2;
}
