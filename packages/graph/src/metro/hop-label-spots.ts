// Where each hop's label goes on the drawing, and which lines have no room for theirs.
import { enforce } from "../enforce.js";
import type { Box } from "./box.js";
import type { RoutedHop } from "./drawing-layout.js";
import { lineBoxesOf, spotClearOf, type LabelSize, type LabelSpot } from "./line-labels.js";

/** The spots found for the hops' labels, and the keys of the lines with no room for theirs. */
export interface HopLabelSpots {
  spots: LabelSpot[];
  unlabelled: string[];
}

/** The spots found for the hops' labels, placed one hop at a time clear of lines, stations, titles and the labels before it, and the keys of the lines with no room. */
export function hopLabelSpotsOf(hops: readonly RoutedHop[], fixedBoxes: readonly Box[], labelSizes: ReadonlyMap<string, LabelSize>): HopLabelSpots {
  const standing = [...fixedBoxes, ...lineBoxesOf(hops.map(({ line }) => line.points))];

  return hops.reduce<HopLabelSpots>(({ spots, unlabelled }, { line: { key, points } }) => {
    const size = labelSizes.get(key);
    enforce(size, `Line ${key} has no label size`);
    const spot = spotClearOf(points, size, [...standing, ...spots.map(({ box }) => box)]);

    return spot ? { spots: [...spots, spot], unlabelled } : { spots, unlabelled: [...unlabelled, key] };
  }, { spots: [], unlabelled: [] });
}
