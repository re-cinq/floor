// The room each main-path hop's name needs above the hop.
import type { AssemblyLineDefinition, DefinitionEdge } from "../assembly-line-definition.js";
import { enforce } from "../enforce.js";
import { boxOf, type BandStation } from "./band-station.js";
import type { Box } from "./box.js";
import { edgeKeyOf } from "./edge-key.js";
import { LINE_GAP, type LabelSize } from "./line-labels.js";
import { mainPathOf } from "./main-path.js";

/** The label box of each main-path hop, centred between the two cards' facing borders and `LINE_GAP` above the hop. */
export function hopLabelRoomsOf(
  definition: AssemblyLineDefinition,
  stations: ReadonlyMap<string, BandStation>,
  labelSizes: ReadonlyMap<string, LabelSize>,
): Box[] {
  const mainEdges = mainPathOf(definition).edges;

  const mainHops = definition.edges.filter((edge) => mainEdges.has(edgeKeyOf(edge)));
  const hops = mainHops.map((edge) => hopOf(edge, stations));

  return hops.filter(({ from, to }) => from.band === to.band).map((hop) => hopLabelRoomOf(hop, labelSizes));
}

/** A main-path hop with the placed stations at its two ends. */
interface PlacedHop {
  readonly key: string;
  readonly from: BandStation;
  readonly to: BandStation;
}

/** The hop with both of its stations looked up, refusing a hop with an unplaced end. */
function hopOf(edge: DefinitionEdge, stations: ReadonlyMap<string, BandStation>): PlacedHop {
  const key = edgeKeyOf(edge);
  const from = stations.get(edge.from);
  const to = stations.get(edge.to);
  enforce(from && to, `The hop ${key} has no placed station at one end`);

  return { key, from, to };
}

/** The label box above one hop. */
function hopLabelRoomOf({ key, from, to }: PlacedHop, labelSizes: ReadonlyMap<string, LabelSize>): Box {
  const size = labelSizes.get(key);
  enforce(size, `The hop ${key} has no label size`);
  const [west, east] = from.x < to.x ? [boxOf(from), boxOf(to)] : [boxOf(to), boxOf(from)];
  const middle = (west.right + east.left) / 2;
  const bottom = from.y - LINE_GAP;

  return { left: middle - size.width / 2, top: bottom - size.height, right: middle + size.width / 2, bottom };
}
