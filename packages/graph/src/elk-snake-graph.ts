// The ELK graph that wraps a long line into rows, alternating direction.
import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api";
import { isExitId, NODE_SIZE } from "./elk-graph";
import type { Size } from "./viewport";

/** The column of each child of a laid-out line, keyed by child id: sorted by x, a child starting past the column's widest right edge opens the next column. */
export function columnsOf(laidOut: ElkNode): Map<string, number> {
  const spans = (laidOut.children ?? []).map(spanOf).sort((first, second) => first.left - second.left);
  const columns = new Map<string, number>();
  let column = -1;
  let widestRight = 0;

  for (const span of spans) {
    if (span.left >= widestRight) column += 1;
    columns.set(span.id, column);
    widestRight = Math.max(widestRight, span.right);
  }

  return columns;
}

interface HorizontalSpan {
  id: string;
  left: number;
  right: number;
}

function spanOf(child: ElkNode): HorizontalSpan {
  const left = child.x ?? 0;

  return { id: child.id, left, right: left + (child.width ?? 0) };
}

const DEFAULT_COLUMNS_PER_ROW = 5;
const ASPECT_STEPS_PER_DOUBLING = 4;
const WIDTH_STEP = 40;

/** What the columns per row are chosen from: the one-row line's column count, the width of a column and the height of its row, and the box: its width over its height, or its width alone when the drawing sets the box's height; undefined until the box is measured. */
export interface RowShapeInput {
  columnCount: number;
  columnWidth: number;
  rowHeight: number;
  boxAspect?: number;
  boxWidth?: number;
}

/** The shape of a line laid out on one row: its column count, the mean width of a column and the row's height, with the box's aspect to fit them into. */
export function rowShapeOf(oneLine: ElkNode, columns: ReadonlyMap<string, number>, { boxAspect, boxWidth }: Pick<RowShapeInput, "boxAspect" | "boxWidth"> = {}): RowShapeInput {
  const columnCount = new Set(columns.values()).size;

  return { columnCount, columnWidth: (oneLine.width ?? 0) / columnCount, rowHeight: oneLine.height ?? 0, boxAspect, boxWidth };
}

/** The columns per row, split evenly as rowsOf splits them: as many as fit the box's width at natural size when the drawing sets the box's height, else those of the row count the viewport fits largest into the box, the fewest rows on a tie; 5 while the box is not measured or the line has no columns. */
export function columnsPerRowFor({ columnCount, columnWidth, rowHeight, boxAspect, boxWidth }: RowShapeInput): number {
  if (columnCount < 1) return DEFAULT_COLUMNS_PER_ROW;
  if (boxWidth !== undefined) return evenlySplit(columnCount, Math.min(columnCount, Math.max(1, Math.floor(boxWidth / columnWidth))));
  if (boxAspect === undefined) return DEFAULT_COLUMNS_PER_ROW;

  const fitOf = (rowCount: number) =>
    Math.min(boxAspect / (Math.ceil(columnCount / rowCount) * columnWidth), 1 / (rowCount * rowHeight));
  const rowCounts = Array.from({ length: columnCount }, (unused, index) => index + 1);
  const bestRowCount = rowCounts.reduce((best, candidate) => (fitOf(candidate) > fitOf(best) ? candidate : best));

  return Math.ceil(columnCount / bestRowCount);
}

/** The columns per row once at most `columnsPerRow` are split evenly over the rows they need. */
function evenlySplit(columnCount: number, columnsPerRow: number): number {
  return Math.ceil(columnCount / Math.ceil(columnCount / columnsPerRow));
}

/** The box's width rounded down to 40 px, so a resize lays the line out again only past a step; undefined until it has a width. */
export function widthBucketOf(box: Size | null): number | undefined {
  if (!box || box.width <= 0) return undefined;

  return Math.floor(box.width / WIDTH_STEP) * WIDTH_STEP;
}

/** The box's width over its height, rounded to a quarter of a doubling so a resize lays the line out again only when the box's shape really changed; undefined until it has a size. */
export function aspectBucketOf(box: Size | null): number | undefined {
  if (!box || box.width <= 0 || box.height <= 0) return undefined;

  return 2 ** (Math.round(Math.log2(box.width / box.height) * ASPECT_STEPS_PER_DOUBLING) / ASPECT_STEPS_PER_DOUBLING);
}

/** The row index of each column of a laid-out line. */
export function rowsOf(columnCount: number, columnsPerRow: number): number[] {
  const rowCount = Math.ceil(columnCount / columnsPerRow);

  return Array.from({ length: columnCount }, (unused, column) => Math.floor((column * rowCount) / columnCount));
}

/** The row of each child when the columns outnumber a row's share, otherwise undefined: the line stays on one row. */
export function wrappedRowsOf(columns: ReadonlyMap<string, number>, columnsPerRow: number): Map<string, number> | undefined {
  const columnCount = new Set(columns.values()).size;
  if (columnCount <= columnsPerRow) return undefined;

  const rowOfColumn = rowsOf(columnCount, columnsPerRow);

  return new Map([...columns].map(([id, column]): [string, number] => [id, rowOfColumn[column]]));
}

/** The rows with each end dot and stub moved to the row of the station at the other end of its edge. */
export function anchoredRowsOf(flat: ElkNode, rowOf: ReadonlyMap<string, number>): Map<string, number> {
  const owners = ownerOfPorts(flat);
  const ends = (flat.edges ?? []).flatMap((edge) => endAnchorsOf(owners.get(edge.sources[0]) ?? "", owners.get(edge.targets[0]) ?? "", rowOf));

  return new Map([...rowOf, ...ends]);
}

function endAnchorsOf(source: string, target: string, rowOf: ReadonlyMap<string, number>): Array<[string, number]> {
  if (END_CHILD_ID.test(source)) return [[source, rowOf.get(target) ?? 0]];
  if (END_CHILD_ID.test(target)) return [[target, rowOf.get(source) ?? 0]];

  return [];
}

const END_CHILD_ID = /:(exit|stub|source-stub)$/;

/** The flat line graph with each row's exit dots merged into one end, as tall as its lines need. */
export function sharedEndsOf(flat: ElkNode, rowOf: ReadonlyMap<string, number>): { flat: ElkNode; rowOf: Map<string, number> } {
  const children = flat.children ?? [];
  const dots = children.filter((child) => isExitId(child.id));
  const dotRows = [...new Set(dots.map((dot) => rowOf.get(dot.id) ?? 0))];
  const ends = dotRows.map((row) => ({ row, end: sharedEndOf(row, dots.filter((dot) => rowOf.get(dot.id) === row)) }));
  const dotIds = new Set(dots.map((dot) => dot.id));
  const keptRows = [...rowOf].filter(([id]) => !dotIds.has(id));

  return {
    flat: { ...flat, children: [...children.filter((child) => !dotIds.has(child.id)), ...ends.map(({ end }) => end)] },
    rowOf: new Map([...keptRows, ...ends.map(({ row, end }): [string, number] => [end.id, row])]),
  };
}

function sharedEndOf(row: number, dots: ElkNode[]): ElkNode {
  const ports = dots.flatMap((dot) => dot.ports ?? []);

  return { ...dots[0], id: sharedEndId(row), height: ports.length * NODE_SIZE.height, ports };
}

/** The flat line graph wrapped into one compound per row, under a root that runs down. */
export function snakeGraphOf(flat: ElkNode, rowOf: ReadonlyMap<string, number>): ElkNode {
  const rowCount = Math.max(...rowOf.values()) + 1;
  const owners = ownerOfPorts(flat);
  const edges = flat.edges ?? [];
  const edgeRows = new Map(edges.map((edge) => [edge.id, sharedRowOf(edge, rowOf, owners)]));
  const crossings = edges.filter((edge) => edgeRows.get(edge.id) === undefined).map((edge) => crossingOf(edge, rowOf, owners));
  const rows = Array.from({ length: rowCount }, (unused, row) => ({
    id: rowId(row),
    layoutOptions: { ...flat.layoutOptions, "elk.direction": directionOf(row), "elk.portConstraints": "FIXED_SIDE", "elk.layered.nodePlacement.bk.fixedAlignment": "LEFTUP" },
    children: (flat.children ?? []).filter((child) => rowOf.get(child.id) === row).map((child) => (isRightRow(row) ? child : mirroredPortsOf(child))),
    ports: crossings.flatMap((crossing) => rowPortsOf(crossing, row)),
    edges: [...edges.filter((edge) => edgeRows.get(edge.id) === row), ...crossings.flatMap((crossing) => rowPartsOf(crossing, row))],
  }));

  return {
    ...flat,
    edges: crossings.map(betweenEdgeOf),
    layoutOptions: { ...flat.layoutOptions, "elk.direction": "DOWN", "elk.hierarchyHandling": "SEPARATE_CHILDREN", "elk.layered.nodePlacement.strategy": "SIMPLE" },
    children: rows,
  };
}

/** The ids of the three parts a between-row edge is split into, and of its two row ports; the layout joins the parts back by these. */
export const rowId = (row: number): string => `row:${row}`;
export const sharedEndId = (row: number): string => `${rowId(row)}:exit`;
export const outPartId = (edgeId: string): string => `${edgeId}#out`;
export const betweenPartId = (edgeId: string): string => `${edgeId}#between`;
export const inPartId = (edgeId: string): string => `${edgeId}#in`;
export const rowOutPortId = (edgeId: string): string => `${edgeId}:rowout`;
export const rowInPortId = (edgeId: string): string => `${edgeId}:rowin`;

interface Crossing {
  edge: ElkExtendedEdge;
  fromRow: number;
  toRow: number;
}

function crossingOf(edge: ElkExtendedEdge, rowOf: ReadonlyMap<string, number>, owners: ReadonlyMap<string, string>): Crossing {
  return { edge, fromRow: endpointRowOf(edge.sources[0], rowOf, owners) ?? 0, toRow: endpointRowOf(edge.targets[0], rowOf, owners) ?? 0 };
}

function rowPortsOf({ edge, fromRow, toRow }: Crossing, row: number): ElkPort[] {
  const rowPort = (id: string, side: string): ElkPort => ({ id, width: 0, height: 0, layoutOptions: { "elk.port.side": side } });
  const outPorts = fromRow === row ? [rowPort(rowOutPortId(edge.id), flowEndSideOf(row))] : [];
  const inPorts = toRow === row ? [rowPort(rowInPortId(edge.id), MIRRORED_SIDE[flowEndSideOf(row)])] : [];

  return [...outPorts, ...inPorts];
}

function rowPartsOf({ edge, fromRow, toRow }: Crossing, row: number): ElkExtendedEdge[] {
  const outParts = fromRow === row ? [{ id: outPartId(edge.id), sources: edge.sources, targets: [rowOutPortId(edge.id)] }] : [];
  const inParts = toRow === row ? [{ id: inPartId(edge.id), sources: [rowInPortId(edge.id)], targets: edge.targets }] : [];

  return [...outParts, ...inParts];
}

function betweenEdgeOf({ edge }: Crossing): ElkExtendedEdge {
  return { id: betweenPartId(edge.id), sources: [rowOutPortId(edge.id)], targets: [rowInPortId(edge.id)], labels: edge.labels };
}

function directionOf(row: number): string {
  return isRightRow(row) ? "RIGHT" : "LEFT";
}

function isRightRow(row: number): boolean {
  return row % 2 === 0;
}

function flowEndSideOf(row: number): string {
  return directionOf(row) === "RIGHT" ? "EAST" : "WEST";
}

function ownerOfPorts(flat: ElkNode): Map<string, string> {
  const portOwners = (flat.children ?? []).flatMap((child) => (child.ports ?? []).map((port): [string, string] => [port.id, child.id]));

  return new Map(portOwners);
}

function endpointRowOf(portId: string, rowOf: ReadonlyMap<string, number>, owners: ReadonlyMap<string, string>): number | undefined {
  return rowOf.get(owners.get(portId) ?? "");
}

function sharedRowOf(edge: ElkExtendedEdge, rowOf: ReadonlyMap<string, number>, owners: ReadonlyMap<string, string>): number | undefined {
  const sourceRow = endpointRowOf(edge.sources[0], rowOf, owners);
  const targetRow = endpointRowOf(edge.targets[0], rowOf, owners);

  return sourceRow === targetRow ? sourceRow : undefined;
}

const MIRRORED_SIDE: Record<string, string> = { WEST: "EAST", EAST: "WEST" };

function mirroredPortsOf(child: ElkNode): ElkNode {
  const ports = (child.ports ?? []).map((port) => mirroredPortOf(port, child.width ?? 0));

  return { ...child, ports };
}

function mirroredPortOf(port: ElkPort, nodeWidth: number): ElkPort {
  const side = port.layoutOptions?.["elk.port.side"] ?? "";

  if (side in MIRRORED_SIDE) return { ...port, layoutOptions: { ...port.layoutOptions, "elk.port.side": MIRRORED_SIDE[side] } };

  return port.x === undefined ? port : { ...port, x: nodeWidth - port.x };
}
