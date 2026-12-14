// Lays out a line as a metro map: stations in snaking bands, hops drawn on a grid.
import type { AssemblyLineDefinition } from "./assembly-line-definition.js";
import type { LayoutOptions, NodeSize } from "./cards.js";
import type { GraphLayout } from "./layout.js";
import { enforce } from "./enforce.js";
import { bentEdgesOf, crossingsOf, linesThroughStations, uselessTurnsOf } from "./layout-geometry.js";
import { boxOf, placedAt, type BandStation } from "./metro/band-station.js";
import { placeBands } from "./metro/bands.js";
import { labelBlockersOf, lineRoomsOf } from "./metro/clear-rooms.js";
import { bandCountFor, type BandEstimate } from "./metro/band-count.js";
import { boundsOf, grow, type Box } from "./metro/box.js";
import { drawingLayoutOf, type RoutedHop } from "./metro/drawing-layout.js";
import { edgeKeyOf } from "./metro/edge-key.js";
import { edgeKindsOf } from "./metro/edge-kinds.js";
import { routeFirstPass, type FirstPass, type LineRequest, type RoutedLine } from "./metro/grid-router.js";
import { hopLabelSpotsOf } from "./metro/hop-label-spots.js";
import { lineToDrawOf, type LineToDraw } from "./metro/line-to-draw.js";
import { bestPlacementOf, rankedPlacementsOf, type PlacementScore } from "./metro/placement-rank.js";
import { limitedSideBandsOf } from "./metro/side-bands.js";
import { stopCardOf, stopDrawnOf, withStops } from "./metro/stop-card.js";
import { stubbedDefinitionOf } from "./metro/stubbed-line.js";
import { wireLengthOf } from "./metro/wire-length.js";

/** Lays out a line as a metro map: the stations, one grid-routed path per hop, and the canvas box. */
export async function layoutMetro(definition: AssemblyLineDefinition, size?: NodeSize, options: LayoutOptions = {}): Promise<GraphLayout> {
  const stubbed = stubbedDefinitionOf(definition);
  if (!stubbed.nodes.length) return NO_STATIONS_LAYOUT;
  const line = lineToDrawOf(definition, stubbed, size, options);
  const firstDrawings = firstDrawingsOf(shortestWiredPlacements(line, bandCountOf(line, options)), line);
  enforce(firstDrawings.length > 0, `Line ${definition.name} has no placement that can be routed`);
  const improved = rankedPlacementsOf(firstDrawings).slice(0, PLACEMENTS_IMPROVED).map((first) => improvedDrawingOf(first, line));

  const { layout, firstUnlabelled } = bestPlacementOf(improved);
  enforce(layout, `Line ${firstUnlabelled} has no room for its label`);

  return layout;
}

/** What a line with no stations lays out as: nothing, in an empty canvas. */
const NO_STATIONS_LAYOUT: GraphLayout = { nodes: [], edges: [], contentBox: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };

/** The estimate's breathing room around the placed cards, in pixels (the prototype's value). */
const ESTIMATE_MARGIN = 60;

/** The band count whose placed cards best fit the box, trying only counts where every band holds at least two main stations except the last, which holds one when the count is odd. */
function bandCountOf(line: LineToDraw, { boxAspect, boxWidth }: LayoutOptions): number {
  const mostBands = Math.ceil(line.main.length / 2);
  const counts = [...Array(mostBands).keys()].map((index) => index + 1);

  const estimateOf = (count: number): BandEstimate => {
    const { left, right, top, bottom } = grow(boundsOf([...placedInBands(line, count).values()].map(boxOf)), ESTIMATE_MARGIN);

    return { count, width: right - left, height: bottom - top };
  };

  return bandCountFor({ counts, estimateOf }, { aspect: boxAspect, width: boxWidth });
}

/** The stations placed in the given number of bands, the side stations dealt out one band after another. */
function placedInBands({ stubbed, main, sizes, sideIds, labelSizes }: LineToDraw, bandCount: number): Map<string, BandStation> {
  const sideBands = new Map(sideIds.map((sideId, index): [string, number] => [sideId, index % bandCount]));

  return placeBands({ definition: stubbed, main, sizes, bandCount, sideBands, labelSizes });
}

/** A placement of the stations and the length of the wires between them. */
interface WiredPlacement {
  readonly stations: Map<string, BandStation>;
  readonly bandCount: number;
  readonly sideBands: ReadonlyMap<string, number>;
  readonly wire: number;
}

/** How many of the shortest-wired placements are routed and scored. */
const PLACEMENTS_KEPT = 8;

/** The placements of every side-row assignment with the shortest wire, the earlier first on ties. */
export function shortestWiredPlacements({ stubbed, main, sizes, sideIds, labelSizes }: LineToDraw, bandCount: number): WiredPlacement[] {
  return limitedSideBandsOf({ stubbed, main, sideIds, bandCount })
    .map((sideBands): WiredPlacement => {
      const stations = placeBands({ definition: stubbed, main, sizes, bandCount, sideBands, labelSizes });

      return { stations, bandCount, sideBands, wire: wireLengthOf(stubbed, stations) };
    })
    .sort((first, second) => first.wire - second.wire)
    .slice(0, PLACEMENTS_KEPT);
}

/** How many of the best placements of the first pass get the second pass, which routes crossing lines again. */
const PLACEMENTS_IMPROVED = 3;

/** A placement's drawing, absent when a line found no room for its label, with what the placement costs. */
interface ScoredDrawing extends PlacementScore {
  readonly layout: GraphLayout | undefined;
  readonly firstUnlabelled: string | undefined;
}

/** A scored drawing of the first pass, which can be improved by the second. */
interface FirstDrawing extends ScoredDrawing {
  readonly placement: WiredPlacement;
  readonly pass: FirstPass;
}

/** The placements routed by the first pass, leaving out those whose routing throws. */
export function firstDrawingsOf(placements: readonly WiredPlacement[], line: LineToDraw): FirstDrawing[] {
  return placements.flatMap((placement) => orElse(() => [firstDrawingOf(placement, line)], []));
}

/** The placement routed by the first pass only, labelled and scored. */
function firstDrawingOf(placement: WiredPlacement, line: LineToDraw): FirstDrawing {
  const pass = routeFirstPass(...routingInputsOf(placement.stations, line));

  return { ...scoredDrawingOf(placement, pass.lines, line), placement, pass };
}

/** The placement after the second pass, labelled and scored again; the first drawing when the second pass throws or ranks no better. */
export function improvedDrawingOf(first: FirstDrawing, line: LineToDraw): ScoredDrawing {
  const [better] = rankedPlacementsOf([first, orElse(() => scoredDrawingOf(first.placement, first.pass.withFewerCrossings(), line), first)]);

  return better;
}

/** What the attempt returns, or the fallback when the attempt throws. */
function orElse<Result>(attempt: () => Result, fallback: Result): Result {
  try {
    return attempt();
  } catch {
    return fallback;
  }
}

/** The placement's lines labelled as a layout, scored by the checks on its lines; a placement with unlabelled lines is scored worst on the rest. */
function scoredDrawingOf({ stations, wire }: WiredPlacement, routed: readonly RoutedLine[], line: LineToDraw): ScoredDrawing {
  const { layout, unlabelled } = drawingOf(stations, routed, line);

  return {
    layout,
    firstUnlabelled: unlabelled[0],
    unlabelled: unlabelled.length,
    linesThroughCards: problemsIn(layout, linesThroughStations),
    crossings: problemsIn(layout, crossingsOf),
    uselessTurns: problemsIn(layout, uselessTurnsOf),
    bentMainHops: problemsIn(layout, (drawn) => bentEdgesOf(drawn).filter((key) => line.mainEdges.has(key))),
    wire,
  };
}

/** How many problems the check finds in the layout; infinitely many when there is no layout. */
function problemsIn(layout: GraphLayout | undefined, check: (drawn: GraphLayout) => readonly unknown[]): number {
  return layout ? check(layout).length : Infinity;
}

/** A placement drawn as a layout, or without one when some lines found no room for their label, with the keys of those lines. */
interface Drawing {
  readonly layout: GraphLayout | undefined;
  readonly unlabelled: readonly string[];
}

/** What routing a placement takes: the boxes of its stations, a request for each hop, and the rooms no line crosses. */
function routingInputsOf(stations: ReadonlyMap<string, BandStation>, line: LineToDraw): [Box[], LineRequest[], Box[]] {
  const routed = withStops(stations, line.stopIds, stopCardOf);

  return [[...routed.values()].map(boxOf), requestsOf(routed, line), lineRoomsOf(stations, line)];
}

/** The placement with each hop's routed line, labelled; no layout when a line has no room for its label. */
function drawingOf(placed: ReadonlyMap<string, BandStation>, routed: readonly RoutedLine[], { definition, stubbed, labelSizes, titleOffsets, stopIds }: LineToDraw): Drawing {
  const stations = withStops(placed, stopIds, stopDrawnOf);
  const kinds = edgeKindsOf(definition);
  const hops = definition.edges.map((edge, index): RoutedHop => ({ edge, ends: stubbed.edges[index], kind: kinds[index], line: routed[index] }));
  const { spots, unlabelled } = hopLabelSpotsOf(hops, labelBlockersOf(stations, titleOffsets), labelSizes);

  return { layout: unlabelled.length ? undefined : drawingLayoutOf([...stations.values()], hops, spots, titleOffsets), unlabelled };
}

/** One request for each hop, between the boxes of its stations, carrying its label size so a self line's loop leaves room. */
function requestsOf(stations: ReadonlyMap<string, BandStation>, { definition, stubbed, mainEdges, labelSizes }: LineToDraw): LineRequest[] {
  return definition.edges.map((edge, index) => {
    const { from, to } = stubbed.edges[index];

    return {
      key: edgeKeyOf(edge),
      from: boxOf(placedAt(stations, from)),
      to: boxOf(placedAt(stations, to)),
      main: mainEdges.has(edgeKeyOf(edge)),
      labelSize: labelSizes.get(edgeKeyOf(edge)),
    };
  });
}
