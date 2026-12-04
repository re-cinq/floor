// What a metro map draws: the line with its stubs, its main path, and the size of every card, title and label.
import type { ElkNode } from "elkjs/lib/elk.bundled.js";
import type { AssemblyLineDefinition } from "../assembly-line-definition";
import { elkGraphOf, labelSizesOf, type ElkGraphOptions, type NodeSize } from "../elk-graph";
import type { Box as TitleBox } from "../elk-layout";
import { enforce } from "../enforce";
import type { CardSize } from "./band-station";
import type { LabelSize } from "./line-labels";
import { mainPathOf, type MainPath } from "./main-path";
import { isPassThrough } from "./pass-through";
import { titleOffsetsOf } from "./title-box";

/** What is drawn: the line, the same line with a stub station as the target of each line to an undeclared station, its main path in order and by edge, each card's and label's size, each title's box relative to its card's centre, the stops, and the stations off the main path. */
export interface LineToDraw {
  readonly definition: AssemblyLineDefinition;
  readonly stubbed: AssemblyLineDefinition;
  readonly main: readonly string[];
  readonly mainEdges: ReadonlySet<string>;
  readonly sizes: ReadonlyMap<string, CardSize>;
  readonly titleOffsets: ReadonlyMap<string, TitleBox>;
  readonly stopIds: ReadonlySet<string>;
  readonly sideIds: readonly string[];
  readonly labelSizes: ReadonlyMap<string, LabelSize>;
}


/** The line to draw: the stubbed line, its main path, and the sizes ELK gives its cards, titles and labels. */
export function lineToDrawOf(definition: AssemblyLineDefinition, stubbed: AssemblyLineDefinition, size: NodeSize | undefined, options: ElkGraphOptions): LineToDraw {
  const mainPath = mainPathWithAnchorOf(definition, stubbed);
  const elkGraph = elkGraphOf(definition, size, options);
  const nodeIds = stubbed.nodes.map(({ id }) => id);

  return {
    definition,
    stubbed,
    main: [...mainPath.nodes],
    mainEdges: mainPath.edges,
    sizes: cardSizesOf(elkGraph),
    titleOffsets: titleOffsetsOf(elkGraph),
    stopIds: stopIdsOf(definition, options),
    sideIds: nodeIds.filter((id) => !mainPath.nodes.has(id)),
    labelSizes: labelSizesOf(definition, options),
  };
}

/** The main path, or the first station of the stubbed line alone when the entry is undeclared, as for a line whose entry has no route on. */
function mainPathWithAnchorOf(definition: AssemblyLineDefinition, stubbed: AssemblyLineDefinition): MainPath {
  const mainPath = mainPathOf(definition);
  const [firstStation] = stubbed.nodes;

  return mainPath.nodes.size ? mainPath : { nodes: new Set([firstStation.id]), edges: new Set() };
}

/** The stations drawn as stops: the pass-through stations when the options compact them. */
function stopIdsOf(definition: AssemblyLineDefinition, { compactStops }: ElkGraphOptions): Set<string> {
  const { nodes } = definition;
  const relays = nodes.filter(({ id }) => isPassThrough(definition, id));

  return new Set(compactStops ? relays.map(({ id }) => id) : []);
}

/** The size of each station's card as ELK was given it, rounded up to the grid. */
function cardSizesOf({ children }: ElkNode): Map<string, CardSize> {
  enforce(children, "The ELK graph has no stations");

  return new Map(children.map(({ id, width, height }): [string, CardSize] => {
    enforce(width, `Station ${id} has no card size`);
    enforce(height, `Station ${id} has no card size`);

    return [id, { width: gridLengthOf(width), height: gridLengthOf(height) }];
  }));
}

/** Cards are sized in multiples of 24 so their sides land on the router's 12 px grid once their centres snap to it. */
const CARD_STEP = 24;

/** The length rounded up to the card step. */
function gridLengthOf(length: number): number {
  return Math.ceil(length / CARD_STEP) * CARD_STEP;
}
