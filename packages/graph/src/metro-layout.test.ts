import { describe, it, expect } from "vitest";
import type { Box, GraphLayout, LaidOutEdge, LaidOutNode } from "./layout";
import { layoutMetro } from "./metro-layout";
import { edgeKeyOf } from "./metro/edge-key";
import { lineOf } from "./metro/bands.fixtures";
import { linesOverLabels, linesThroughStations } from "./layout-geometry";
import { edgeLabelOf } from "./elk-graph";
import { LINE_GAP } from "./metro/line-labels";
import { cardOf, isCrossing, isOverlapping, pointsOf } from "./metro-layout.fixtures";

function unlabelledKeysOf({ edges }: GraphLayout): string[] {
  return edges.filter(({ labelBox }) => labelBox.maxX <= labelBox.minX || labelBox.maxY <= labelBox.minY).map(edgeKeyOf);
}

function pointCountOf(path: string): number {
  return (path.match(/[ML]/g) ?? []).length;
}

function hopLabelRoomOf(edge: LaidOutEdge, nodes: LaidOutNode[]): Box {
  const [west, east] = nodes.filter(({ id }) => id === edge.from || id === edge.to).sort((first, second) => first.x - second.x);
  const { width, height } = edgeLabelOf(edge);
  const middle = (west.x + west.width / 2 + east.x - east.width / 2) / 2;

  return { minX: middle - width / 2, minY: west.y - LINE_GAP - height, maxX: middle + width / 2, maxY: west.y - LINE_GAP };
}

const fourStationIds = ["a", "b", "c", "d"];
const fourStationLine = lineOf(
  "four",
  fourStationIds,
  fourStationIds.slice(1).map((to, index) => ({ from: fourStationIds[index], to, on: "success" })),
);

describe("layoutMetro", () => {
  const threeStationLine = lineOf("straight", ["a", "b", "c"], [
    { from: "a", to: "b", on: "success" },
    { from: "b", to: "c", on: "success" },
  ]);

  it("draws every hop of a three-station line as a two-point forward line", async () => {
    const layout = await layoutMetro(threeStationLine);

    expect(layout.edges.map((edge) => ({ edge: `${edge.from}->${edge.to}`, kind: edge.kind, points: pointCountOf(edge.d) }))).toEqual([
      { edge: "a->b", kind: "forward", points: 2 },
      { edge: "b->c", kind: "forward", points: 2 },
    ]);
  });

  it("lists an out port on the east border and an in port on the west border for each hop of a three-station line", async () => {
    const layout = await layoutMetro(threeStationLine);
    const [a, b, c] = layout.nodes;
    const eastOf = (node: LaidOutNode) => ({ x: node.x + node.width / 2, y: node.y });
    const westOf = (node: LaidOutNode) => ({ x: node.x - node.width / 2, y: node.y });

    expect(layout.nodes.map(({ id, ports }) => ({ id, ports }))).toEqual([
      { id: "a", ports: [{ edge: edgeKeyOf({ from: "a", to: "b", on: "success" }), side: "out", ...eastOf(a) }] },
      {
        id: "b",
        ports: [
          { edge: edgeKeyOf({ from: "a", to: "b", on: "success" }), side: "in", ...westOf(b) },
          { edge: edgeKeyOf({ from: "b", to: "c", on: "success" }), side: "out", ...eastOf(b) },
        ],
      },
      { id: "c", ports: [{ edge: edgeKeyOf({ from: "b", to: "c", on: "success" }), side: "in", ...westOf(c) }] },
    ]);
  });

  const lineWithSideStation = {
    ...lineOf("side", ["a", "b", "c", "s"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "b", to: "s", on: "failure" },
      { from: "s", to: "b", on: "success" },
    ]),
    exit: "c",
  };

  it("places a side station below the main row with no line through a station", async () => {
    const layout = await layoutMetro(lineWithSideStation);
    const centreYById = new Map(layout.nodes.map((node) => [node.id, node.y]));
    const centreYOf = (id: string) => centreYById.get(id) ?? 0;

    expect({ sideBelowMain: centreYOf("s") > centreYOf("b"), linesThroughStations: linesThroughStations(layout) }).toEqual({
      sideBelowMain: true,
      linesThroughStations: [],
    });
  });

  it("gives every line of a side-station line a label beside it, clear of lines and stations", async () => {
    const layout = await layoutMetro(lineWithSideStation);
    const { edges, nodes } = layout;
    const overlappingNodesOf = (edge: LaidOutEdge) => nodes.filter((node) => isOverlapping(edge.labelBox, cardOf(node)));

    expect({
      unlabelled: unlabelledKeysOf(layout),
      linesOverLabels: linesOverLabels(layout),
      labelsOverStations: edges.flatMap((edge) => overlappingNodesOf(edge).map((node) => ({ edge: edgeKeyOf(edge), station: node.id }))),
    }).toEqual({ unlabelled: [], linesOverLabels: [], labelsOverStations: [] });
  });

  it("marks the hop back to b as back and the other hops of a side-station line as forward", async () => {
    const layout = await layoutMetro(lineWithSideStation);

    expect(layout.edges.map((edge) => ({ edge: edgeKeyOf(edge), kind: edge.kind }))).toEqual([
      { edge: edgeKeyOf({ from: "a", to: "b", on: "success" }), kind: "forward" },
      { edge: edgeKeyOf({ from: "b", to: "c", on: "success" }), kind: "forward" },
      { edge: edgeKeyOf({ from: "b", to: "s", on: "failure" }), kind: "forward" },
      { edge: edgeKeyOf({ from: "s", to: "b", on: "success" }), kind: "back" },
    ]);
  });

  it("puts each label's mid at the centre of its box, vertical when the box is upright", async () => {
    const layout = await layoutMetro(lineWithSideStation);

    const centredOn = ({ labelBox }: LaidOutEdge) => {
      const width = labelBox.maxX - labelBox.minX;
      const height = labelBox.maxY - labelBox.minY;

      return { x: labelBox.minX + width / 2, y: labelBox.minY + height / 2, vertical: height > width };
    };

    expect(layout.edges.map(({ mid }) => mid)).toEqual(layout.edges.map(centredOn));
  });

  it("moves the drawing so its least x and y are the 16 px margin and the content box closes 16 px past its greatest", async () => {
    const layout = await layoutMetro(lineWithSideStation);
    const cards = layout.nodes.map(cardOf);
    const lineBoxes = layout.edges.map((edge) => {
      const points = pointsOf(edge.d);

      return {
        minX: Math.min(...points.map((point) => point.x)),
        minY: Math.min(...points.map((point) => point.y)),
        maxX: Math.max(...points.map((point) => point.x)),
        maxY: Math.max(...points.map((point) => point.y)),
      };
    });
    const drawn = [...cards, ...lineBoxes, ...layout.edges.map((edge) => edge.labelBox)];
    const leftmost = Math.min(...drawn.map((box) => box.minX));
    const topmost = Math.min(...drawn.map((box) => box.minY));
    const rightmost = Math.max(...drawn.map((box) => box.maxX));
    const bottommost = Math.max(...drawn.map((box) => box.maxY));

    expect({ least: { x: leftmost, y: topmost }, contentBox: layout.contentBox }).toEqual({
      least: { x: 16, y: 16 },
      contentBox: { minX: 0, minY: 0, maxX: rightmost + 16, maxY: bottommost + 16 },
    });
  });

  it("draws a long line in more bands in a square box than in a 4:1 box", async () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h"];
    const hops = ids.slice(1).map((to, index) => ({ from: ids[index], to, on: "success" }));
    const longLine = lineOf("long", ids, hops);
    const bandsIn = (layout: GraphLayout) => new Set(layout.nodes.map((node) => node.y)).size;

    const squareLayout = await layoutMetro(longLine, undefined, { boxAspect: 1 });
    const wideLayout = await layoutMetro(longLine, undefined, { boxAspect: 4 });

    expect({ squareHasMoreBands: bandsIn(squareLayout) > bandsIn(wideLayout) }).toEqual({ squareHasMoreBands: true });
  });

  it("puts a side station in the side row of the band holding the main stations it links to", async () => {
    const ids = ["a", "b", "c", "d", "e", "f", "g", "h", "s"];
    const mainHops = ids.slice(1, 8).map((to, index) => ({ from: ids[index], to, on: "success" }));
    const longLine = {
      ...lineOf("long-side", ids, [...mainHops, { from: "g", to: "s", on: "failure" }, { from: "s", to: "g", on: "success" }]),
      exit: "h",
    };

    const layout = await layoutMetro(longLine, undefined, { boxAspect: 1 });

    const centreYById = new Map(layout.nodes.map((node) => [node.id, node.y]));
    const centreYOf = (id: string) => centreYById.get(id) ?? 0;
    const mainCentreYs = ids.slice(0, 8).map(centreYOf);
    const bandsBelowG = mainCentreYs.filter((centreY) => centreY > centreYOf("g"));
    const nextBandY = Math.min(...bandsBelowG, Infinity);

    expect({
      bands: new Set(mainCentreYs).size > 1,
      sideRowOfItsNeighbours: centreYOf("s") > centreYOf("g") && centreYOf("s") < nextBandY,
    }).toEqual({ bands: true, sideRowOfItsNeighbours: true });
  });

  it("draws a four-station line in 1 band in a 4:1 box, the 60 px margin making the long drawing less extreme", async () => {
    const layout = await layoutMetro(fourStationLine, undefined, { boxAspect: 4 });

    expect(new Set(layout.nodes.map((node) => node.y)).size).toEqual(1);
  });

  it("draws a four-station line in 2 bands in a tall 0.3 box", async () => {
    const layout = await layoutMetro(fourStationLine, undefined, { boxAspect: 0.3 });

    expect(new Set(layout.nodes.map((node) => node.y)).size).toEqual(2);
  });
  it("draws a line with two side stations in 2 bands in a square box, the side stations spread over the bands", async () => {
    const ids = ["a", "b", "c", "d", "s", "t"];
    const sideLine = {
      ...lineOf("spread-side", ids, [
        { from: "a", to: "b", on: "success" },
        { from: "b", to: "c", on: "success" },
        { from: "c", to: "d", on: "success" },
        { from: "b", to: "s", on: "failure" },
        { from: "s", to: "b", on: "success" },
        { from: "c", to: "t", on: "failure" },
        { from: "t", to: "c", on: "success" },
      ]),
      exit: "d",
    };

    const layout = await layoutMetro(sideLine, undefined, { boxAspect: 1 });

    const mainStations = layout.nodes.filter((node) => ["a", "b", "c", "d"].includes(node.id));
    expect(new Set(mainStations.map((node) => node.y)).size).toEqual(2);
  });

  it("keeps every port on its own card's border when a busy station has more line ends than its card fits", async () => {
    const ids = ["a", "b", "c", "d"];
    const busyLine = lineOf("busy", ids, [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "c", to: "d", on: "success" },
      { from: "b", to: "c", on: "retry" },
      { from: "b", to: "c", on: "escalate" },
      { from: "c", to: "b", on: "again" },
      { from: "c", to: "b", on: "redo" },
    ]);

    const layout = await layoutMetro(busyLine);

    const offCardPorts = layout.nodes.flatMap(({ id, x: centreX, y: centreY, width, height, ports }) =>
      ports
        .filter((port) => Math.abs(port.x - centreX) > width / 2 || Math.abs(port.y - centreY) > height / 2)
        .map(({ edge, side }) => ({ id, edge, side })),
    );

    expect(offCardPorts).toEqual([]);
  });

  it("keeps other lines out of the room above each main hop in a 4:1 box", async () => {
    const mainIds = ["a", "b", "c", "d", "e", "f", "g"];
    const gapDropLine = {
      ...lineOf("gap-drop", [...mainIds, "s", "t"], [
        ...mainIds.slice(1).map((to, index) => ({ from: mainIds[index], to, on: "success" })),
        { from: "a", to: "t", on: "failed" },
        { from: "a", to: "s", on: "docs_only" },
        { from: "b", to: "t", on: "failed" },
        { from: "e", to: "t", on: "failed" },
        { from: "f", to: "t", on: "failed" },
        { from: "f", to: "s", on: "docs" },
      ]),
      exit: "g",
    };

    const { edges, nodes } = await layoutMetro(gapDropLine, undefined, { boxAspect: 4 });

    const mainHops = edges.filter((edge) => edge.on === "success");
    const linesInRooms = mainHops.flatMap((hop) =>
      edges.filter((other) => other !== hop && isCrossing(other.d, hopLabelRoomOf(hop, nodes))).map((other) => ({ hop: edgeKeyOf(hop), line: edgeKeyOf(other) })),
    );

    expect(linesInRooms).toEqual([]);
  });

  it("places a side station's self line label of 109 px when the east border has no room for it", async () => {
    const selfLine = { from: "review", to: "review", on: "failed", iterationMax: 1 };
    const sideLine = lineOf("self-side", ["start", "review", "end"], [
      { from: "start", to: "end", on: "ok" },
      { from: "start", to: "review", on: "f" },
      { from: "review", to: "end", on: "g" },
      selfLine,
    ]);

    const { edges } = await layoutMetro(sideLine);

    const { labelBox } = edges.filter((edge) => edgeKeyOf(edge) === edgeKeyOf(selfLine))[0];
    expect({ labelWidth: labelBox.maxX - labelBox.minX }).toEqual({ labelWidth: edgeLabelOf(selfLine).width });
  });

  it("labels every hop of a line whose side station has two 32-character outcomes in a square box, though one placement has no room for them", async () => {
    const longOutcome = "review-whole|review-whole|failed";
    const crowdedLine = lineOf("crowded-labels", ["a", "b", "c", "s"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      { from: "a", to: "s", on: longOutcome },
      { from: "s", to: "b", on: longOutcome },
    ]);

    const layout = await layoutMetro(crowdedLine, undefined, { boxAspect: 1 });

    expect({ unlabelled: unlabelledKeysOf(layout) }).toEqual({ unlabelled: [] });
  });
});
