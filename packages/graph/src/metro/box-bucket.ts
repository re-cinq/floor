// Rounds the canvas box into buckets, so a resize lays the line out again only when the box really changed.
import type { Size } from "../viewport.js";

const ASPECT_STEPS_PER_DOUBLING = 4;
const WIDTH_STEP = 40;

/** The box's width rounded down to 40 px, so a resize lays the line out again only past a step; undefined until it has a width. */
export function widthBucketOf(box: (Pick<Size, "width"> & Partial<Size>) | null): number | undefined {
  if (!box || box.width <= 0) return undefined;

  return Math.floor(box.width / WIDTH_STEP) * WIDTH_STEP;
}

/** The box's width over its height, rounded to a quarter of a doubling so a resize lays the line out again only when the box's shape really changed; undefined until it has a size. */
export function aspectBucketOf(box: Size | null): number | undefined {
  if (!box || box.width <= 0 || box.height <= 0) return undefined;

  return 2 ** (Math.round(Math.log2(box.width / box.height) * ASPECT_STEPS_PER_DOUBLING) / ASPECT_STEPS_PER_DOUBLING);
}
