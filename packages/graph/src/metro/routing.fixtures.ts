import { enforce } from "../enforce";
import type { Box } from "./grid-router";
import type { Point } from "./box";

export function borderOf(card: Box, point: Point): string {
  const touched = { north: point.y === card.top, south: point.y === card.bottom, west: point.x === card.left, east: point.x === card.right };
  const touching = Object.entries(touched).find(([, isTouched]) => isTouched);
  enforce(touching, `The point ${point.x},${point.y} is on no border of the card`);

  return touching[0];
}

export function distanceBetween(first: Point, second: Point): number {
  return Math.abs(first.x - second.x) + Math.abs(first.y - second.y);
}

export function lastPointOf(points: readonly Point[]): Point {
  return points[points.length - 1];
}
