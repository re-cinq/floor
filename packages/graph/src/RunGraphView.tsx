// Renders an assembly line — lays out the nodes/connectors from graph-view-model and hands drawing to its sibling files; every node also says its outcomes and badges as text, so meaning never rests on color alone.
import { useCallback, useMemo, useState } from "react";
import { useToggle } from "./use-toggle.js";
import type { AssemblyLineDefinition } from "./assembly-line-definition.js";
import { useLayout } from "./use-layout.js";
import type { LayoutOptions } from "./cards.js";
import type { GraphLayout } from "./layout.js";
import { useElementSize } from "./use-element-size.js";
import { aspectBucketOf, widthBucketOf } from "./metro/box-bucket.js";
import { drawingOf, type Drawing } from "./run-graph-drawing.js";
import { mainPathOf } from "./metro/main-path.js";
import { reachabilityOf } from "./metro/reachability.js";
import { isPassThrough } from "./metro/pass-through.js";
import { neighbourhoodOf } from "./metro/neighbourhood.js";
import { visitedPartOf } from "./metro/visited-part.js";
import { typeFamilyOf } from "./node-type-family.js";
import { deriveVisibleGraph, type VisibleGraph } from "./graph-view-model.js";
import GraphSvg, { type DescribedNode, type LineMarks } from "./GraphSvg.js";
import { useKeyboardCursor } from "./use-keyboard-cursor.js";
import GraphViewport from "./GraphViewport.js";
import { useLayoutChanges } from "./use-layout-changes.js";
import {
  useStationVisits,
  useTakenLines,
  type RunOverlay,
} from "./use-run-overlay.js";
import { edgeKeyOf } from "./metro/edge-key.js";
import { useNodeTooltip } from "./use-node-tooltip.js";
import NodeTooltip from "./NodeTooltip.js";
import { nodeTooltipOf } from "./node-tooltip.js";
import { useNodeSize } from "./use-node-size.js";
import RunGraphLegend from "./RunGraphLegend.js";
import { revealBoxOf } from "./run-graph-geometry.js";
import styles from "./run-graph.module.css";

export interface RunGraphViewProps {
  definition: AssemblyLineDefinition;
  onSelectNode?: (nodeId: string) => void;
  onSelectLine?: (key: string) => void;
  /** The line the inspector shows, drawn bold. */
  selectedLineKey?: string | null;
  /** The node the inspector shows, drawn with a ring; its outgoing hops draw bold. */
  selectedNodeId?: string | null;
  /** Height at the bottom of the graph that the inspector covers. */
  coveredBelow?: number;
  /** Draws the pass-through stations as small stops rather than cards. */
  compactStops?: boolean;
  /** Fades the stations and lines off the main line. */
  mainPathOnly?: boolean;
  /** The connector to draw as the one that was taken. */
  takenEdge?: { from: string; to: string; on: string };
  run?: RunOverlay;
  /** Stations that wait on someone, by id, and what they wait on: an open visit there reads as waiting, not working. */
  waiting?: Readonly<Record<string, string>>;
  /** Draws the whole line or only the part the run walked; defaults to the walked part when a run is given. */
  show?: "all" | "visited";
  /** "box" (the default) cuts a long line into the number of bands whose drawing is closest in shape to the box; "width" cuts it into the fewest bands that still read at scale 0.8 in the box's width and makes the canvas as tall as the drawing, for a page that caps the height itself. */
  fit?: "box" | "width";
}

// The graph: laid out by the metro layout, then fitted to the panel by the viewport. Until the layout resolves, the panel and legend show with an empty canvas.
export default function RunGraphView(givenProps: RunGraphViewProps) {
  const wholeLine = useWholeLine(givenProps);
  const props = useMemo(
    () => ({ ...givenProps, ...wholeLine }),
    [givenProps, wholeLine],
  );
  const graph = useMemo(
    () => deriveVisibleGraph(props.definition),
    [props.definition],
  );

  if (graph.nodes.length === 0) {
    return <EmptyGraph />;
  }

  return (
    <section
      className={props.fit === "width" ? `${styles.panel} ${styles.fitWidth}` : styles.panel}
      aria-label={`Graph of ${props.definition.name}`}
    >
      <GraphCanvas view={props} graph={graph} />
      <RunGraphLegend families={familiesOf(graph)} />
    </section>
  );
}

/** The whole definition or the part the run visited, and the toggle between them, offered only with a run. Until it is pressed, the default follows the props, so a run that arrives after the first draw still opens on its visited part. */
function useWholeLine({ definition, run, show }: RunGraphViewProps) {
  const [pressedOn, setPressedOn] = useState<boolean | null>(null);
  const wholeLineOn = pressedOn ?? (show ?? (run ? "visited" : "all")) === "all";
  const toggleWholeLine = useCallback(() => setPressedOn(!wholeLineOn), [wholeLineOn]);
  const shown = useMemo(
    () =>
      run && !wholeLineOn ? visitedPartOf(definition, run.visits) : definition,
    [definition, run, wholeLineOn],
  );

  return useMemo(
    () => ({
      definition: shown,
      wholeLineOn,
      onToggleWholeLine: run ? toggleWholeLine : undefined,
    }),
    [shown, wholeLineOn, run, toggleWholeLine],
  );
}

interface ShownView extends RunGraphViewProps {
  wholeLineOn: boolean;
  onToggleWholeLine?: () => void;
}

interface GraphCanvasProps {
  view: ShownView;
  graph: VisibleGraph;
}

/** The drawing in its viewport, and the tooltip of the node under the pointer or the focus (run-viz FR4.1h). */
function GraphCanvas({ view, graph }: GraphCanvasProps) {
  const { canvas, laid, tooltip, marks, toggles, setHoveredId } =
    useGraphCanvasState(view, graph);

  return (
    <>
      <div data-graph-canvas className={styles.canvas} {...canvas} {...tooltip.handlers}>
        {laid && (
          <GraphViewport
            drawing={laid.view}
            reveal={revealOf(laid, view.selectedNodeId)}
            coveredBelow={view.coveredBelow}
            {...toggles}
          >
            <GraphSvg
              laid={laid}
              {...drawnFrom(view)}
              describedNode={describedNodeOf(tooltip)}
              onHover={setHoveredId}
              marks={marks}
            />
          </GraphViewport>
        )}
      </div>
      <GraphTooltip {...tooltip} definition={view.definition} />
    </>
  );
}

/** What the drawing needs from the view: the line's name, and what is selected and how to select. */
function drawnFrom(view: RunGraphViewProps) {
  const { name } = view.definition;
  const { onSelectNode, onSelectLine, selectedLineKey, selectedNodeId } = view;

  return {
    name,
    onSelectNode,
    onSelectLine,
    selectedLineKey,
    selectedNodeId,
  };
}

/** Everything the canvas draws from: the laid-out drawing, wrapped to the canvas's shape, the tooltip, the marks on its elements and the viewport's two toggles. */
function useGraphCanvasState(view: ShownView, graph: VisibleGraph) {
  const { canvasRef, box } = useCanvasBox(view.fit);
  const { unreachable, mainPath, mainPathOnly, toggleMainPath, taken, visits } =
    useLineMarkings(view);
  const { lit, setHoveredId } = useHoverNeighbourhood(view.definition);
  const keyboard = useKeyboardCursor(view.definition);
  const { layout, laidGraph, changes, stops, compactStops, toggleCompactStops } =
    useStopsLayout(view, graph, { visits, taken, box });
  const laid = useMemo(
    () => layout && drawingOf(layout, laidGraph, view.definition.name, stops),
    [layout, laidGraph, view.definition.name, stops],
  );
  const toggles = {
    mainPathOn: mainPathOnly,
    onToggleMainPath: toggleMainPath,
    compactStopsOn: compactStops,
    onToggleCompactStops: toggleCompactStops,
    wholeLineOn: view.wholeLineOn,
    onToggleWholeLine: view.onToggleWholeLine,
  };

  return {
    canvas: { ref: canvasRef, style: view.fit === "width" && laid ? { height: laid.view.height } : undefined },
    laid,
    tooltip: useNodeTooltip(),
    marks: { lit, mainPath, unreachable, keyboard, ...changes, taken, visits, takenEdgeKey: view.takenEdge && edgeKeyOf(view.takenEdge) },
    toggles,
    setHoveredId,
  };
}

/** The canvas, measured, and what the layout wraps to from its size: the width alone when the drawing sets the height, else the shape. */
function useCanvasBox(fit: RunGraphViewProps["fit"]) {
  const [canvasRef, canvasSize] = useElementSize<HTMLDivElement>();
  const box = fit === "width" ? { boxWidth: widthBucketOf(canvasSize) } : { boxAspect: aspectBucketOf(canvasSize) };

  return { canvasRef, box };
}

/** The stations no start leads to, the lines a run took, and the main line of the definition while `mainPathOnly` is set (else null). */
function useLineMarkings({
  definition,
  run,
  waiting,
  mainPathOnly: initialMainPathOnly,
}: RunGraphViewProps) {
  const [mainPathOnly, toggleMainPath] = useToggle({
    initiallyOn: initialMainPathOnly,
  });
  const unreachable = useMemo(
    () => reachabilityOf(definition).unreachable,
    [definition],
  );
  const mainPath = useMemo(
    () => (mainPathOnly ? mainPathOf(definition) : null),
    [definition, mainPathOnly],
  );

  return {
    unreachable,
    mainPath,
    mainPathOnly,
    toggleMainPath,
    taken: useTakenLines(definition, run),
    visits: useStationVisits(run, waiting),
  };
}

/** The layout, asked to compact its stops when `compactStops` is set, and the stations drawn as stops: the pass-through ones. */
function useStopsLayout(
  { definition, compactStops: initialCompactStops }: RunGraphViewProps,
  graph: VisibleGraph,
  { visits, taken, box }: Pick<LineMarks, "visits" | "taken"> & { box: Pick<LayoutOptions, "boxAspect" | "boxWidth"> },
) {
  const [compactStops, toggleCompactStops] = useToggle({
    initiallyOn: initialCompactStops,
  });
  const layoutOptions = useMemo(
    () => ({ compactStops, takenCounts: taken, ...box }),
    [compactStops, taken, box.boxAspect, box.boxWidth],
  );
  const stops = useMemo(
    () => stopsOf({ definition, compactStops }, graph),
    [definition, compactStops, graph],
  );

  const layout = useLayout(definition, useNodeSize(definition, visits), undefined, layoutOptions);

  return {
    layout,
    laidGraph: useLaidGraph(layout, graph),
    changes: useLayoutChanges(layout, graph),
    stops,
    compactStops,
    toggleCompactStops,
  };
}

/** The graph the layout was made for: until a new layout resolves, the old one draws with its own stations rather than dropping those the new graph lacks, which would fade back in as removed. */
function useLaidGraph(layout: GraphLayout | null, graph: VisibleGraph) {
  return useMemo(() => graph, [layout]);
}

function stopsOf(
  { definition, compactStops }: RunGraphViewProps,
  { nodes }: VisibleGraph,
): ReadonlySet<string> {
  const nodeIds = nodes.map((node) => node.id);

  return new Set(
    nodeIds.filter(
      (nodeId) => compactStops && isPassThrough(definition, nodeId),
    ),
  );
}

/** The neighbourhood of the node under the pointer or the focus, or null while there is none. */
function useHoverNeighbourhood(definition: RunGraphViewProps["definition"]) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const lit = useMemo(
    () => (hoveredId ? neighbourhoodOf(definition, hoveredId) : null),
    [hoveredId, definition],
  );

  return { lit, setHoveredId };
}

function revealOf(laid: Drawing, selectedNodeId: string | null | undefined) {
  const { nodes } = laid.layout;
  const selected = nodes.find((node) => node.id === selectedNodeId);

  return selected && revealBoxOf(selected, laid.view, selected.height);
}

function familiesOf(graph: VisibleGraph) {
  return new Set(graph.nodes.map((node) => typeFamilyOf(node.type)));
}

/** The node the tooltip is up for, and the tooltip's id its group points at. */
function describedNodeOf({
  id,
  anchor,
}: ReturnType<typeof useNodeTooltip>): DescribedNode | null {
  return anchor ? { nodeId: anchor.nodeId, tooltipId: id } : null;
}

function GraphTooltip({
  id,
  anchor,
  definition,
}: ReturnType<typeof useNodeTooltip> & {
  definition: RunGraphViewProps["definition"];
}) {
  const tooltip = anchor && nodeTooltipOf(anchor.nodeId, definition);

  return anchor && tooltip ? (
    <NodeTooltip id={id} tooltip={tooltip} anchor={anchor} />
  ) : null;
}

function EmptyGraph() {
  return (
    <p className={styles.empty}>This assembly line has no nodes to draw.</p>
  );
}
