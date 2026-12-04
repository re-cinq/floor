// Runs ELK on a line's graph and maps the result into what the view draws.
import ELK, { type ElkEdgeSection, type ElkLabel, type ElkNode, type ElkPort } from "elkjs/lib/elk.bundled.js";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import { elkGraphOf, isExitId, type ElkGraphOptions, type NodeSize } from "./elk-graph";
import { unwrapSnake } from "./elk-snake-layout";
import { anchoredRowsOf, columnsOf, columnsPerRowFor, rowShapeOf, sharedEndsOf, snakeGraphOf, wrappedRowsOf } from "./elk-snake-graph";
import { edgeKeyOf } from "./metro/edge-key";

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

export interface ElkLayout {
  nodes: {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    ports: { edge: string; side: "in" | "out"; x: number; y: number }[];
    titleBox?: Box;
  }[];
  edges: {
    from: string;
    to: string;
    on: string;
    kind: "forward" | "back" | "self";
    d: string;
    mid: { x: number; y: number; vertical: boolean };
    labelBox: Box;
  }[];
  contentBox: { minX: number; minY: number; maxX: number; maxY: number };
}

export type LaidOutNode = ElkLayout["nodes"][number];
export type LaidOutEdge = ElkLayout["edges"][number];

/** Lays out a line with ELK: node centres, one SVG path and label centre per edge, and the canvas box. */
export async function layoutWithElk(definition: AssemblyLineDefinition, size?: NodeSize, options?: ElkGraphOptions): Promise<ElkLayout> {
  const flat = elkGraphOf(definition, size, options);
  const oneLine = await new ELK().layout(structuredClone(flat));
  const columns = columnsOf(oneLine);
  const wrappedRows = wrappedRowsOf(columns, columnsPerRowFor(rowShapeOf(oneLine, columns, options)));
  const snake = wrappedRows && sharedEndsOf(flat, anchoredRowsOf(flat, wrappedRows));
  const laidOut = snake ? unwrapSnake(await new ELK().layout(snakeGraphOf(snake.flat, snake.rowOf)), definition.edges.map(edgeKeyOf)) : await withSharedEnd(flat, oneLine);
  const nodes = nodesOf(laidOut);

  return {
    nodes,
    edges: edgesOf(laidOut, definition, columns),
    contentBox: { minX: 0, minY: 0, maxX: laidOut.width ?? 0, maxY: laidOut.height ?? 0 },
  };
}

async function withSharedEnd(flat: ElkNode, oneLine: ElkNode): Promise<ElkNode> {
  const children = flat.children ?? [];
  if (!children.some((child) => isExitId(child.id))) return oneLine;

  const { flat: sharedFlat } = sharedEndsOf(flat, new Map(children.map((child): [string, number] => [child.id, 0])));

  return new ELK().layout(structuredClone(sharedFlat));
}

/** The nodes ELK laid out, as centres with their ports and title boxes. */
function nodesOf(laidOut: ElkNode): LaidOutNode[] {
  return (laidOut.children ?? []).map(({ id, x: left = 0, y: top = 0, width = 0, height = 0, ports = [], labels }) => ({
    id,
    x: left + width / 2,
    y: top + height / 2,
    width,
    height,
    ports: ports.map((port) => portOf(port, left, top)),
    ...titleBoxOf(labels, left, top),
  }));
}

function titleBoxOf(labels: ElkLabel[] | undefined, left: number, top: number): { titleBox?: Box } {
  if (!labels?.length) return {};
  const { minX, minY, maxX, maxY } = labelBoxOf(labels[0]);

  return { titleBox: { minX: left + minX, minY: top + minY, maxX: left + maxX, maxY: top + maxY } };
}

function portOf({ id, x: portLeft = 0, y: portTop = 0, width = 0, height = 0 }: ElkPort, left: number, top: number): LaidOutNode["ports"][number] {
  const separator = id.lastIndexOf(":");

  return {
    edge: id.slice(0, separator),
    side: id.slice(separator + 1) === "in" ? "in" : "out",
    x: left + portLeft + width / 2,
    y: top + portTop + height / 2,
  };
}

function edgesOf(laidOut: ElkNode, definition: AssemblyLineDefinition, columns: Map<string, number>): LaidOutEdge[] {
  const laidOutEdges = new Map((laidOut.edges ?? []).map((laidOutEdge) => [laidOutEdge.id, laidOutEdge]));

  return definition.edges.map((edge) => {
    const { from, to, on } = edge;
    const laidOutEdge = laidOutEdges.get(edgeKeyOf(edge));
    const labelBox = labelBoxOf(laidOutEdge?.labels?.[0]);

    return {
      from,
      to,
      on,
      kind: edgeKindOf(from, to, columns),
      d: pathOf(laidOutEdge?.sections?.[0]),
      mid: centreOf(labelBox),
      labelBox,
    };
  });
}

function pathOf(section?: ElkEdgeSection): string {
  if (!section) return "";
  const { startPoint, bendPoints = [], endPoint } = section;

  return [startPoint, ...bendPoints, endPoint].map(({ x: pointX, y: pointY }, index) => `${index === 0 ? "M" : "L"} ${pointX} ${pointY}`).join(" ");
}

function labelBoxOf(label?: ElkLabel): Box {
  const { x: left = 0, y: top = 0, width = 0, height = 0 } = label ?? {};

  return { minX: left, minY: top, maxX: left + width, maxY: top + height };
}

/** The centre of a label box, drawn horizontally. */
export function centreOf({ minX, minY, maxX, maxY }: Box): LaidOutEdge["mid"] {
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, vertical: false };
}

function edgeKindOf(from: string, to: string, columns: Map<string, number>): LaidOutEdge["kind"] {
  if (from === to) return "self";

  return (columns.get(to) ?? 0) > (columns.get(from) ?? 0) ? "forward" : "back";
}
