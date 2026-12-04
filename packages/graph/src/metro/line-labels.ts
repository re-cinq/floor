// Where a name sits beside the stretch of line it labels.
import { keptPerPoints } from "./kept-per-points";
import { overlaps, type Box, type Point } from "./box";

export const LINE_GAP = 3;
const SLIDE_STEP = 12;
const BEFORE = -1;
const AFTER = 1;

type Stretch = readonly [Point, Point];

/** A box for a label and whether its text stands upright. */
export interface LabelSpot { box: Box; upright: boolean }
/** The size of a label's box. */
export interface LabelSize { width: number; height: number }
/** The stretch to label, the label's size, and what the label must keep clear of. */
export interface LabelRequest { points: readonly Point[]; size: LabelSize; lines: readonly (readonly Point[])[]; blockers: readonly Box[] }

/** The first spot clear of blockers and lines, trying the longest stretch first, sliding along it, on both sides. */
export function labelSpotOf({ points, size, lines, blockers }: LabelRequest): LabelSpot | undefined {
  return spotClearOf(points, size, [...blockers, ...lineBoxesOf(lines)]);
}

/** The first spot clear of the obstacles, trying the longest stretch first, sliding along it, on both sides. */
export function spotClearOf(points: readonly Point[], size: LabelSize, obstacles: readonly Box[]): LabelSpot | undefined {
  const stretches = stretchesLongestFirst(points);
  const candidates = [...stretches.flatMap(([start, end]) => slidesAlong(start, end, size)), ...stretches.flatMap((stretch) => flatSpotsBeside(stretch, size))];

  return candidates.find((spot) => !obstacles.some((obstacle) => overlaps(obstacle, spot.box)));
}

/** The flat boxes of every stretch of every line. */
export function lineBoxesOf(lines: readonly (readonly Point[])[]): Box[] {
  return lines.flatMap(segmentBoxesOf);
}

/** The flat spots east then west of a vertical stretch, centred on it, when the stretch is as tall as the text. */
function flatSpotsBeside([start, end]: Stretch, size: LabelSize): LabelSpot[] {
  if (start.x !== end.x || Math.abs(end.y - start.y) < size.height) return [];

  return [AFTER, BEFORE].map((side) => ({ box: boxBeside(start, end, size, { shift: 0, side }), upright: false }));
}

/** The boxes, flat as the segments they are, of each stretch of a line. */
const segmentBoxesOf = keptPerPoints((line): Box[] => stretchesOf(line).map(([start, end]) => ({ left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), right: Math.max(start.x, end.x), bottom: Math.max(start.y, end.y) })));

/** The stretches, longest first, in order when lengths tie. */
function stretchesLongestFirst(points: readonly Point[]): Stretch[] {
  return stretchesOf(points).sort((first, second) => lengthOf(second) - lengthOf(first));
}

/** The straight-line distance between a stretch's two ends. */
function lengthOf([start, end]: Stretch): number {
  return Math.hypot(end.x - start.x, end.y - start.y);
}

/** The spots on both sides of the stretch, from its middle outwards in steps, while the label stays within the stretch. */
function slidesAlong(start: Point, end: Point, size: LabelSize): LabelSpot[] {
  const upright = start.x === end.x;
  const boxSize = upright ? { width: size.height, height: size.width } : size;
  const room = upright ? Math.abs(end.y - start.y) - boxSize.height : Math.abs(end.x - start.x) - boxSize.width;

  if (room < 0) return [];

  const steps = [...Array.from({ length: Math.floor(room / 2 / SLIDE_STEP) + 1 }).keys()];
  const shifts = steps.flatMap((step) => (step === 0 ? [0] : [step * SLIDE_STEP, -step * SLIDE_STEP]));
  const sides = upright ? [AFTER, BEFORE] : [BEFORE, AFTER];

  return shifts.flatMap((shift) => sides.map((side) => spotBeside(start, end, boxSize, { shift, side, upright })));
}

/** The spot for a label on one side of a stretch, upright when the stretch is vertical. */
function spotBeside(start: Point, end: Point, boxSize: LabelSize, placement: { shift: number; side: number; upright: boolean }): LabelSpot {
  return { box: boxBeside(start, end, boxSize, placement), upright: placement.upright };
}

/** The box `LINE_GAP` off one side of a stretch, centred on it and moved along it by the shift. */
function boxBeside(start: Point, end: Point, boxSize: LabelSize, { shift, side }: { shift: number; side: number }): Box {
  const centre = start.x === end.x
    ? { x: start.x + side * (LINE_GAP + boxSize.width / 2), y: (start.y + end.y) / 2 + shift }
    : { x: (start.x + end.x) / 2 + shift, y: start.y + side * (LINE_GAP + boxSize.height / 2) };

  return { left: centre.x - boxSize.width / 2, top: centre.y - boxSize.height / 2, right: centre.x + boxSize.width / 2, bottom: centre.y + boxSize.height / 2 };
}

/** The pairs of neighbouring points, in order. */
function stretchesOf(points: readonly Point[]): Stretch[] {
  return points.slice(1).map((end, index): Stretch => [points[index], end]);
}
