import { describe, it, expect } from "vitest";
import type { Box, GraphLayout, LaidOutNode } from "./layout";
import { crossingsOf, linesAlongside, linesOverLabels, linesThroughStations, linesThroughTitles, tinyTurns, uselessTurnsOf } from "./layout-geometry";
import { compactStopDropsPinned, metroCases, pinnedCounts, type MetroCase } from "./metro-layout.geometry.fixtures";
import { STOP_PORT_Y } from "./elk-graph";
import { layoutMetro } from "./metro-layout";
import { boxOf } from "./metro/band-station";
import { edgeKeyOf } from "./metro/edge-key";
import { mainPathOf } from "./metro/main-path";
import { isPassThrough } from "./metro/pass-through";
import { stopCardOf } from "./metro/stop-card";

const LAYOUT_TIMEOUT = 60_000;
const layouts = new Map<string, Promise<GraphLayout>>();

const layoutOf = ({ name, definition, boxAspect, compactStops }: MetroCase): Promise<GraphLayout> => {
  const cached = layouts.get(name) ?? layoutMetro(definition, undefined, { boxAspect, compactStops });
  layouts.set(name, cached);

  return cached;
};

const pointsOf = (path: string): { across: number; down: number }[] => {
  const numbers = (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

  return Array.from({ length: numbers.length / 2 }, (unused, index) => ({ across: numbers[index * 2], down: numbers[index * 2 + 1] }));
};

const isStraight = (path: string): boolean => {
  const points = pointsOf(path);

  return new Set(points.map(({ across }) => across)).size === 1 || new Set(points.map(({ down }) => down)).size === 1;
};

type Spot = { x: number; y: number };
type Rim = { left: number; right: number; top: number; bottom: number };

const isOnSide = (spot: Spot, { left, right, top, bottom }: Rim): boolean => (spot.x === left || spot.x === right) && spot.y >= top && spot.y <= bottom;

const isOnEnd = (spot: Spot, { left, right, top, bottom }: Rim): boolean => (spot.y === top || spot.y === bottom) && spot.x >= left && spot.x <= right;

const isOnBorder = (spot: Spot, rim: Rim): boolean => isOnSide(spot, rim) || isOnEnd(spot, rim);

const stopCardBoxOf = (node: LaidOutNode) => {
  const { height } = stopCardOf({ ...node, band: 0, side: false });
  const circleCentre = node.y - node.height / 2 + STOP_PORT_Y;

  return boxOf({ ...node, band: 0, side: false, y: circleCentre, height });
};

const portBoxOf = (node: LaidOutNode, { definition, compactStops }: MetroCase) =>
  compactStops && isPassThrough(definition, node.id) ? stopCardBoxOf(node) : boxOf({ ...node, band: 0, side: false });

const labelBoxes = ({ edges }: GraphLayout): { edge: string; box: Box }[] => edges.map((edge) => ({ edge: edgeKeyOf(edge), box: edge.labelBox }));

const overlapping = (first: Box, second: Box): boolean => first.minX < second.maxX && first.maxX > second.minX && first.minY < second.maxY && first.maxY > second.minY;

const endOf = ({ d }: GraphLayout["edges"][number]): string => JSON.stringify(pointsOf(d).at(-1));

const sharesPort = (first: GraphLayout["edges"][number], second: GraphLayout["edges"][number]): boolean => first.to === second.to && endOf(first) === endOf(second);

const closePairsOf = (layout: GraphLayout) => {
  const byKey = new Map(layout.edges.map((edge) => [edgeKeyOf(edge), edge]));

  return linesAlongside(layout, 24).map((pair) => ({ ...pair, merging: sharesPort(byKey.get(pair.edge)!, byKey.get(pair.beside)!) }));
};

const mainHopsOf = (edges: GraphLayout["edges"], { definition }: MetroCase) => edges.filter((edge) => mainPathOf(definition).edges.has(edgeKeyOf(edge)));

const isCompactStopDrop = ({ from, d }: GraphLayout["edges"][number], { definition, compactStops }: MetroCase): boolean => {
  const [start, ...rest] = pointsOf(d);

  return compactStops && isPassThrough(definition, from) && rest.at(-1)!.down !== start.down;
};

const mergesPinned: Record<string, number> = Object.fromEntries(metroCases.map(({ name }) => [name, name.startsWith("feature-planning") ? 2 : 0]));

describe("layoutMetro geometry", () => {
  it.each(metroCases)("routes no line of $name through a station", async (metroCase) => {
    expect(linesThroughStations(await layoutOf(metroCase))).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("draws no line of $name over a label", async (metroCase) => {
    expect(linesOverLabels(await layoutOf(metroCase))).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("draws no line of $name through a marker's title", async (metroCase) => {
    expect(linesThroughTitles(await layoutOf(metroCase))).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("keeps the lines of $name 24 px apart, save lines merging into one port", async (metroCase) => {
    const tooClose = closePairsOf(await layoutOf(metroCase)).filter(({ merging }) => !merging);

    expect(tooClose).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("merges the pinned number of line pairs into one port in $name", async (metroCase) => {
    const merges = closePairsOf(await layoutOf(metroCase)).filter(({ merging }) => merging);

    expect(merges).toHaveLength(mergesPinned[metroCase.name]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("makes no turn under 12 px in $name", async (metroCase) => {
    expect(tinyTurns(await layoutOf(metroCase), 12)).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("places every label of $name in a box of positive size", async (metroCase) => {
    const { edges } = await layoutOf(metroCase);
    const unplaced = edges.filter(({ labelBox }) => !(labelBox.maxX > labelBox.minX && labelBox.maxY > labelBox.minY)).map(edgeKeyOf);

    expect(unplaced).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("overlaps no two labels in $name", async (metroCase) => {
    const boxes = labelBoxes(await layoutOf(metroCase));
    const overlaps = boxes.flatMap((first, index) => boxes.slice(index + 1).filter((second) => overlapping(first.box, second.box)).map((second) => [first.edge, second.edge]));

    expect(overlaps).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("puts every port of $name on its station's border", async (metroCase) => {
    const { nodes } = await layoutOf(metroCase);
    const strayPorts = nodes.flatMap(({ id, ports, ...rest }) => {
      const rim = portBoxOf({ id, ports, ...rest }, metroCase);

      return ports.filter((port) => !isOnBorder(port, rim)).map(({ edge }) => `${id} ${edge}`);
    });

    expect(strayPorts).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("draws every main hop of $name as one straight segment, save a drop leaving a compact stop", async (metroCase) => {
    const { edges } = await layoutOf(metroCase);
    const mustBeStraight = mainHopsOf(edges, metroCase).filter((edge) => !isCompactStopDrop(edge, metroCase));
    const bent = mustBeStraight.filter(({ d }) => !isStraight(d)).map(edgeKeyOf);

    expect(bent).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("draws every line of $name at right angles", async (metroCase) => {
    const { edges } = await layoutOf(metroCase);
    const slanted = edges.filter(({ d }) => {
      const points = pointsOf(d);

      return points.slice(1).some((point, index) => point.across !== points[index].across && point.down !== points[index].down);
    });

    expect(slanted.map(edgeKeyOf)).toEqual([]);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("drops the pinned number of main hops round a compact stop's title in $name", async (metroCase) => {
    const { edges } = await layoutOf(metroCase);

    expect(mainHopsOf(edges, metroCase).filter((edge) => isCompactStopDrop(edge, metroCase))).toHaveLength(compactStopDropsPinned[metroCase.name] ?? 0);
  }, LAYOUT_TIMEOUT);

  it.each(metroCases)("counts crossings and useless turns of $name as pinned", async (metroCase) => {
    const layout = await layoutOf(metroCase);

    expect({ crossings: crossingsOf(layout).length, uselessTurns: uselessTurnsOf(layout).length }).toEqual(pinnedCounts[metroCase.name]);
  }, LAYOUT_TIMEOUT);
});
