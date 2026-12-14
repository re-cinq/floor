// The size of every card a line is drawn with, and of its labels.
import type { AssemblyLineDefinition, DefinitionEdge, DefinitionNode } from "./assembly-line-definition.js";
import { limitTextsOf } from "./edge-limit-texts.js";
import { declaredIdsOf } from "./metro/declared-ids.js";
import { edgeKeyOf } from "./metro/edge-key.js";
import { isPassThrough } from "./metro/pass-through.js";
import { countWidthOf } from "./metro/taken-count.js";
import { nodeTitle } from "./node-tooltip.js";
import { typeFamilyOf } from "./node-type-family.js";

const NODE_SIZE = { width: 140, height: 60 };
const MARKER_SIZE = { width: 22, height: NODE_SIZE.height };
const STUB_SIZE = 14;
const STOP_HEIGHT = 46;
/** The height of a stop's circle centre from the top of its box. */
export const STOP_PORT_Y = 14;
const STOP_MIN_WIDTH = 32;
const STOP_CHAR_WIDTH = 6.8;
const STOP_PADDING = 10;
const TARGET_STUB_SUFFIX = "stub";
const SOURCE_STUB_SUFFIX = "source-stub";
const LABEL_HEIGHT = 16;
const LABEL_CHAR_WIDTH = 7.3;
const LABEL_PADDING = 6;
// Match the 14 px bold title font under a marker.
const TITLE_CHAR_WIDTH = 8;
const TITLE_PADDING = 8;
const TITLE_HEIGHT = 16;

/** The size a card takes unless its node id gives it a width of its own. */
export interface NodeSize {
  width: number;
  height: number;
  /** A card's own width by node id; cards without one take `width`. */
  widthOf?: (nodeId: string) => number;
}

export interface LayoutOptions {
  /** Draws each pass-through station as a small stop instead of a card. */
  compactStops?: boolean;
  /** How many times a run took each line by edge key; a line taken twice or more reserves room for its count. */
  takenCounts?: ReadonlyMap<string, number>;
  /** The width over the height of the box the line is drawn in; the main path is cut into the number of bands whose drawing is shaped closest to it. */
  boxAspect?: number;
  /** The width of the box when the drawing sets its height: the main path is cut into the fewest bands that still read at 0.8 scale in it, before boxAspect. */
  boxWidth?: number;
}

/** A card's id and size, and the size of its title when it has one. */
export interface Card {
  id: string;
  width: number;
  height: number;
  title?: { width: number; height: number };
}

/** One card per declared node, then one per undeclared-target stub, then one per undeclared-source stub: markers 22x60, stops by their title, others as sized. */
export function cardsOf(definition: AssemblyLineDefinition, size: NodeSize = NODE_SIZE, options: LayoutOptions = {}): Card[] {
  return [
    ...definition.nodes.map((node) => nodeCardOf(definition, node, size, options)),
    ...undeclaredStubsOf(definition),
  ];
}

function nodeCardOf(definition: AssemblyLineDefinition, { id, type }: DefinitionNode, size: NodeSize, options: LayoutOptions): Card {
  if (options.compactStops && isPassThrough(definition, id)) return stopCardOf(id);
  if (typeFamilyOf(type) === "marker") return markerCardOf(id);

  return { id, width: size.widthOf?.(id) ?? size.width, height: size.height };
}

function stopCardOf(nodeId: string): Card {
  const width = Math.max(STOP_MIN_WIDTH, Math.ceil(nodeTitle(nodeId).length * STOP_CHAR_WIDTH + STOP_PADDING));

  return { id: nodeId, width, height: STOP_HEIGHT };
}

function markerCardOf(nodeId: string): Card {
  const text = nodeTitle(nodeId);

  return { id: nodeId, ...MARKER_SIZE, title: { width: Math.ceil(text.length * TITLE_CHAR_WIDTH + TITLE_PADDING), height: TITLE_HEIGHT } };
}

function undeclaredStubsOf(definition: AssemblyLineDefinition): Card[] {
  const declaredIds = declaredIdsOf(definition);
  const undeclaredTargetEdges = definition.edges.filter((edge) => !declaredIds.has(edge.to));
  const undeclaredSourceEdges = definition.edges.filter((edge) => !declaredIds.has(edge.from));

  return [
    ...undeclaredTargetEdges.map((edge) => stubCardOf(targetStubIdOf(edge))),
    ...undeclaredSourceEdges.map((edge) => stubCardOf(sourceStubIdOf(edge))),
  ];
}

function stubCardOf(id: string): Card {
  return { id, width: STUB_SIZE, height: STUB_SIZE };
}

/** The id of the stub card a line gets whose target no station declares. */
export function targetStubIdOf(edge: DefinitionEdge): string {
  return `${edgeKeyOf(edge)}:${TARGET_STUB_SUFFIX}`;
}

/** The id of the stub card a line gets whose source no station declares. */
export function sourceStubIdOf(edge: DefinitionEdge): string {
  return `${edgeKeyOf(edge)}:${SOURCE_STUB_SUFFIX}`;
}

/** Whether the id is that of a stub card a line gets whose target no station declares. */
export function isTargetStubId(id: string): boolean {
  return id.endsWith(`:${TARGET_STUB_SUFFIX}`);
}

/** The key of the line a target stub card was made for. */
export function edgeKeyOfTargetStubId(id: string): string {
  return id.slice(0, -`:${TARGET_STUB_SUFFIX}`.length);
}

/** The room a line's label takes: its text, and the size that text needs. */
export interface EdgeLabel {
  text: string;
  width: number;
  height: number;
}

/** The size of each line's label by `edgeKeyOf` key. */
export function labelSizesOf(definition: AssemblyLineDefinition, options: LayoutOptions): Map<string, EdgeLabel> {
  return new Map(definition.edges.map((edge) => [edgeKeyOf(edge), takenLabelOf(edge, options)]));
}

function takenLabelOf(edge: DefinitionEdge, { takenCounts }: LayoutOptions): EdgeLabel {
  return edgeLabelOf(edge, takenCounts?.get(edgeKeyOf(edge)));
}

export function edgeLabelOf(edge: DefinitionEdge, takenCount = 0): EdgeLabel {
  const text = [edge.on, ...limitTextsOf(edge)].join(" · ");

  return {
    text,
    width: Math.ceil(text.length * LABEL_CHAR_WIDTH + LABEL_PADDING + countWidthOf(takenCount)),
    height: LABEL_HEIGHT,
  };
}
