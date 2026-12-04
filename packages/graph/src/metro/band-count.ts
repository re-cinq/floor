// How many bands a line's drawing is cut into for the box it is shown in.
import { enforce } from "../enforce";

/** One candidate cut of a line's drawing and the size it would take. */
export interface BandEstimate {
  count: number;
  width: number;
  height: number;
}

/** The box the drawing is shown in: its width/height ratio, or its width when it scrolls down. */
export interface DrawingBox {
  aspect?: number;
  width?: number;
}

/** The smallest scale at which station cards still read. */
const READABLE_SCALE = 0.8;

/** Picks how many bands to cut the drawing into. */
export function bandCountFor(estimates: readonly BandEstimate[], box?: DrawingBox): number {
  enforce(estimates.length > 0, "No band estimates to choose from");
  const boxWidth = box?.width;
  if (isMeasured(boxWidth)) return bandCountForWidth(estimates, boxWidth);

  const boxAspect = box?.aspect;
  if (!isMeasured(boxAspect)) return 1;

  return estimates.reduce((best, candidate) =>
    aspectMiss(candidate, boxAspect) < aspectMiss(best, boxAspect) ? candidate : best,
  ).count;
}

/** A box dimension counts only when it is measured: a number above 0, so neither 0 nor NaN. */
function isMeasured(value: number | undefined): value is number {
  return value !== undefined && value > 0;
}

/** The fewest bands that read in the width, else the most bands there are. */
function bandCountForWidth(estimates: readonly BandEstimate[], boxWidth: number): number {
  return (fewestReadable(estimates, boxWidth) ?? estimates[estimates.length - 1]).count;
}

/** How far an estimate's shape is from the box's, as a log ratio so wide and tall misses weigh the same. */
function aspectMiss(estimate: BandEstimate, boxAspect: number): number {
  return Math.abs(Math.log(estimate.width / estimate.height / boxAspect));
}

/** The first estimate, fewest bands first, that still reads at the readable scale in the given width. */
function fewestReadable(estimates: readonly BandEstimate[], boxWidth: number): BandEstimate | undefined {
  return estimates.find((estimate) => estimate.width * READABLE_SCALE <= boxWidth);
}
