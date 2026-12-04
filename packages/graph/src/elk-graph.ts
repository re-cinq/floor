// The input graph ELK lays out for a line.
import type { ElkLabel, ElkNode, ElkPort } from "elkjs/lib/elk-api";
import type { AssemblyLineDefinition, DefinitionEdge } from "./assembly-line-definition";
import { limitTextsOf } from "./edge-limit-texts";
import { declaredIdsOf } from "./metro/declared-ids";
import { edgeKeyOf } from "./metro/edge-key";
import { mainPathOf } from "./metro/main-path";
import { incomingEdgesOf, outgoingEdgesOf } from "./metro/node-edges";
import { isPassThrough } from "./metro/pass-through";
import { countWidthOf } from "./metro/taken-count";
import { nodeTitle } from "./node-tooltip";
import { typeFamilyOf } from "./node-type-family";

export const NODE_SIZE = { width: 140, height: 60 };
// Card height keeps ELK from centring stations on a shorter marker, which made sub-16px turns.
const MARKER_SIZE = { width: 22, height: NODE_SIZE.height };
const PORT_SIZE = 8;
const EXIT_DOT_SIZE = 14;
const STUB_SIZE = 14;
const STOP_HEIGHT = 46;
/** The height of a stop's circle centre from the top of its box. */
export const STOP_PORT_Y = 14;
const STOP_MIN_WIDTH = 32;
const STOP_CHAR_WIDTH = 6.8;
const STOP_PADDING = 10;

interface StubEnd {
  idSuffix: string;
  direction: "in" | "out";
  side: "WEST" | "EAST";
}

const TARGET_STUB: StubEnd = { idSuffix: "stub", direction: "in", side: "WEST" };
const SOURCE_STUB: StubEnd = { idSuffix: "source-stub", direction: "out", side: "EAST" };
const LABEL_HEIGHT = 16;
const LABEL_CHAR_WIDTH = 7.3;
const LABEL_PADDING = 6;
// Match the 14 px bold title font under a marker.
const TITLE_CHAR_WIDTH = 8;
const TITLE_PADDING = 8;
const TITLE_HEIGHT = 16;
const FIXED_SIDE = { "elk.portConstraints": "FIXED_SIDE" };

const LAYOUT_OPTIONS = {
  "elk.algorithm": "layered",
  "elk.direction": "RIGHT",
  "elk.edgeRouting": "ORTHOGONAL",
  "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
  "elk.layered.cycleBreaking.strategy": "MODEL_ORDER",
  "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
  "elk.spacing.nodeNode": "36",
  "elk.layered.spacing.nodeNodeBetweenLayers": "56",
  "elk.spacing.edgeEdge": "12",
  "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
  "elk.spacing.edgeNode": "18",
  "elk.layered.spacing.edgeNodeBetweenLayers": "18",
  "elk.spacing.edgeLabel": "4",
  "elk.edgeLabels.placement": "CENTER",
};

/** Builds the ELK input graph for a line: one child per node, markers 22x22, others 140x60 unless sized. */
export interface NodeSize {
  width: number;
  height: number;
  /** A card's own width by node id; cards without one take `width`. */
  widthOf?: (nodeId: string) => number;
}

export interface ElkGraphOptions {
  /** Draws each pass-through station as a small stop instead of a card. */
  compactStops?: boolean;
  /** How many times a run took each line by edge key; a line taken twice or more reserves room for its count. */
  takenCounts?: ReadonlyMap<string, number>;
  /** The width over the height of the box the line is drawn in; a long line wraps into the rows that fill it best. */
  boxAspect?: number;
  /** The width of the box when the drawing sets its height: a long line wraps into as many columns as fit it at natural size, before boxAspect. */
  boxWidth?: number;
}

export function elkGraphOf(definition: AssemblyLineDefinition, size: NodeSize = NODE_SIZE, options: ElkGraphOptions = {}): ElkNode {
  const exitDotEdges = exitDotEdgesOf(definition);

  return {
    id: "root",
    layoutOptions: LAYOUT_OPTIONS,
    children: [
      ...definition.nodes.map((node) => options.compactStops && isPassThrough(definition, node.id) ? stopOf(definition, node.id) : ({
        id: node.id,
        ...(typeFamilyOf(node.type) === "marker" ? MARKER_SIZE : { width: size.widthOf?.(node.id) ?? size.width, height: size.height }),
        layoutOptions: FIXED_SIDE,
        ...markerTitleOf(node.id, node.type),
        ports: [
          ...incomingEdgesOf(definition, node.id)
            .filter((edge) => !exitDotEdges.includes(edge))
            .map((edge) => portOf(edge, "in", "WEST")),
          ...outgoingEdgesOf(definition, node.id).map((edge) => portOf(edge, "out", "EAST")),
        ],
      })),
      ...exitDotEdges.map(exitDotOf),
      ...undeclaredStubsOf(definition),
    ],
    edges: definition.edges.map((edge) => ({
      id: edgeKeyOf(edge),
      sources: [`${edgeKeyOf(edge)}:out`],
      targets: [`${edgeKeyOf(edge)}:in`],
      labels: [takenLabelOf(edge, options)],
    })),
  };
}

function markerTitleOf(nodeId: string, type: AssemblyLineDefinition["nodes"][number]["type"]): Pick<ElkNode, "labels" | "layoutOptions"> {
  if (typeFamilyOf(type) !== "marker") return {};
  const text = nodeTitle(nodeId);

  return {
    labels: [{ text, width: Math.ceil(text.length * TITLE_CHAR_WIDTH + TITLE_PADDING), height: TITLE_HEIGHT }],
    layoutOptions: { ...FIXED_SIDE, "elk.nodeLabels.placement": "OUTSIDE V_BOTTOM H_CENTER" },
  };
}

function stopOf(definition: AssemblyLineDefinition, nodeId: string): ElkNode {
  const width = Math.max(STOP_MIN_WIDTH, Math.ceil(nodeTitle(nodeId).length * STOP_CHAR_WIDTH + STOP_PADDING));
  const [incoming] = incomingEdgesOf(definition, nodeId);
  const [outgoing] = outgoingEdgesOf(definition, nodeId);

  return {
    id: nodeId,
    width,
    height: STOP_HEIGHT,
    layoutOptions: { "elk.portConstraints": "FIXED_POS" },
    ports: [
      { id: `${edgeKeyOf(incoming)}:in`, x: 0, y: STOP_PORT_Y, width: 0, height: 0 },
      { id: `${edgeKeyOf(outgoing)}:out`, x: width, y: STOP_PORT_Y, width: 0, height: 0 },
    ],
  };
}

function exitDotEdgesOf(definition: AssemblyLineDefinition): DefinitionEdge[] {
  const mainEdges = mainPathOf(definition).edges;

  return definition.edges.filter((edge) => edge.to === definition.exit && !mainEdges.has(edgeKeyOf(edge)));
}

/** Whether a laid-out child is an exit dot, or the shared end that merges a row's exit dots. */
export const isExitId = (id: string): boolean => id.endsWith(EXIT_SUFFIX);

const EXIT_SUFFIX = ":exit";

function exitDotOf(edge: DefinitionEdge): ElkNode {
  return {
    id: `${edgeKeyOf(edge)}${EXIT_SUFFIX}`,
    width: EXIT_DOT_SIZE,
    height: EXIT_DOT_SIZE,
    layoutOptions: FIXED_SIDE,
    ports: [portOf(edge, "in", "WEST")],
  };
}

function undeclaredStubsOf(definition: AssemblyLineDefinition): ElkNode[] {
  const declaredIds = declaredIdsOf(definition);
  const undeclaredTargetEdges = definition.edges.filter((edge) => !declaredIds.has(edge.to));
  const undeclaredSourceEdges = definition.edges.filter((edge) => !declaredIds.has(edge.from));

  return [
    ...undeclaredTargetEdges.map((edge) => stubOf(edge, TARGET_STUB)),
    ...undeclaredSourceEdges.map((edge) => stubOf(edge, SOURCE_STUB)),
  ];
}

/** The id of the stub node ELK gives a line whose target no station declares. */
export function targetStubIdOf(edge: DefinitionEdge): string {
  return `${edgeKeyOf(edge)}:${TARGET_STUB.idSuffix}`;
}

/** The id of the stub node ELK gives a line whose source no station declares. */
export function sourceStubIdOf(edge: DefinitionEdge): string {
  return `${edgeKeyOf(edge)}:${SOURCE_STUB.idSuffix}`;
}

/** Whether the id is that of a stub node ELK gives a line whose target no station declares. */
export function isTargetStubId(id: string): boolean {
  return id.endsWith(`:${TARGET_STUB.idSuffix}`);
}

function stubOf(edge: DefinitionEdge, { idSuffix, direction, side }: StubEnd): ElkNode {
  return {
    id: `${edgeKeyOf(edge)}:${idSuffix}`,
    width: STUB_SIZE,
    height: STUB_SIZE,
    layoutOptions: FIXED_SIDE,
    ports: [portOf(edge, direction, side)],
  };
}

function portOf(edge: DefinitionEdge, direction: "in" | "out", side: "WEST" | "EAST"): ElkPort {
  return {
    id: `${edgeKeyOf(edge)}:${direction}`,
    width: PORT_SIZE,
    height: PORT_SIZE,
    layoutOptions: { "elk.port.side": side },
  };
}

/** The room a line's label takes: its text, and the size that text needs. */
export interface EdgeLabel extends ElkLabel {
  text: string;
  width: number;
  height: number;
}

/** The size of each line's label by `edgeKeyOf` key, the room ELK is given for it. */
export function labelSizesOf(definition: AssemblyLineDefinition, options: ElkGraphOptions): Map<string, EdgeLabel> {
  return new Map(definition.edges.map((edge) => [edgeKeyOf(edge), takenLabelOf(edge, options)]));
}

function takenLabelOf(edge: DefinitionEdge, { takenCounts }: ElkGraphOptions): EdgeLabel {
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
