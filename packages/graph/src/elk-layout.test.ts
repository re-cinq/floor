import { describe, it, expect } from "vitest";
import { layoutWithElk } from "./elk-layout";
import { edgeKeyOf } from "./metro/edge-key";
import { singleReviewDefinition, featurePlanningDefinition, implementationDefinition } from "./definition.fixtures";
import { markerLine } from "./metro/line.fixtures";

function straightSegmentOf(path: string): number[] {
  const [, ...coordinates] = path.match(/^M (\S+) (\S+) L (\S+) (\S+)$/)!;

  return coordinates.map(Number);
}

function lastPointOf(path: string): { x: number; y: number } {
  const [, endX, endY] = path.match(/(\S+)\s+(\S+)\s*$/)!;

  return { x: Number(endX), y: Number(endY) };
}

function endsOf(nodes: { id: string; height: number }[]): { id: string; height: number }[] {
  return nodes.filter((node) => node.id.endsWith(":exit")).map(({ id, height }) => ({ id, height }));
}

const LINE_STOPS_SHORT_OF_END = 8;

function isOnEnd(point: { x: number; y: number }, end: { x: number; y: number; width: number; height: number }, reach: number): boolean {
  const withinX = Math.abs(point.x - end.x) <= end.width / 2 + reach;
  const withinY = Math.abs(point.y - end.y) <= end.height / 2;

  return withinX && withinY;
}

describe("layoutWithElk", () => {
  const twoStationLine = markerLine({ kind: "agent", entry: "write", nodeIds: ["write", "done"], edges: [["write", "done", "success"]] });

  it("returns one 140x60 node centred at 82,42 and no edges for a single-station line", async () => {
    const singleStationLine = markerLine({ kind: "agent", entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    const { nodes, edges } = await layoutWithElk(singleStationLine);

    expect({ nodes, edges }).toEqual({
      nodes: [{ id: "review", x: 82, y: 42, width: 140, height: 60, ports: [] }],
      edges: [],
    });
  });

  it("returns the 164x84 root as the content box for a single-station line", async () => {
    const singleStationLine = markerLine({ kind: "agent", entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    const { contentBox } = await layoutWithElk(singleStationLine);

    expect(contentBox).toEqual({ minX: 0, minY: 0, maxX: 164, maxY: 84 });
  });

  it("returns a forward write -> done success edge", async () => {
    const { edges } = await layoutWithElk(twoStationLine);

    expect(edges[0]).toMatchObject({ from: "write", to: "done", on: "success", kind: "forward" });
  });

  it("returns the forward write -> done path as one horizontal segment from write's right edge to done's left edge", async () => {
    const { nodes, edges } = await layoutWithElk(twoStationLine);
    const write = nodes.find((node) => node.id === "write")!;
    const done = nodes.find((node) => node.id === "done")!;

    const [startX, startY, endX, endY] = straightSegmentOf(edges[0].d);

    expect({
      startsAtOrRightOfWrite: startX >= write.x + write.width / 2,
      endsAtOrLeftOfDone: endX <= done.x - done.width / 2,
      isHorizontal: startY === endY,
      withinStationHeight: startY >= write.y - write.height / 2 && startY <= write.y + write.height / 2,
    }).toEqual({ startsAtOrRightOfWrite: true, endsAtOrLeftOfDone: true, isHorizontal: true, withinStationHeight: true });
  });

  it("returns the write -> done success mid as the horizontal centre of its label box", async () => {
    const { edges } = await layoutWithElk(twoStationLine);
    const { minX, minY, maxX, maxY } = edges[0].labelBox;

    expect(edges[0].mid).toEqual({ x: (minX + maxX) / 2, y: (minY + maxY) / 2, vertical: false });
  });

  it("returns the write -> done success label box as 58 wide and 16 high", async () => {
    const { edges } = await layoutWithElk(twoStationLine);
    const { minX, minY, maxX, maxY } = edges[0].labelBox;

    expect({ width: maxX - minX, height: maxY - minY }).toEqual({ width: 58, height: 16 });
  });

  it("returns one out port on write's right edge at the path start for the write -> done success line", async () => {
    const { nodes, edges } = await layoutWithElk(twoStationLine);
    const write = nodes.find((node) => node.id === "write")!;
    const [startX, startY] = straightSegmentOf(edges[0].d);
    const rightEdge = write.x + write.width / 2;

    expect(
      write.ports.map((port) => ({
        edge: port.edge,
        side: port.side,
        nearRightEdge: Math.abs(port.x - rightEdge) <= 5 && Math.abs(port.x - startX) <= 5,
        onPathStart: port.y === startY,
      })),
    ).toEqual([{ edge: "write|done|success", side: "out", nearRightEdge: true, onPathStart: true }]);
  });

  it("returns a drawn triage|escalation|escalated edge when escalation is undeclared", async () => {
    const danglingLine = markerLine({
      kind: "agent",
      entry: "triage",
      nodeIds: ["triage", "done"],
      edges: [
        ["triage", "done", "success"],
        ["triage", "escalation", "escalated"],
      ],
    });

    const { edges } = await layoutWithElk(danglingLine);
    const danglingEdge = edges.find((edge) => edge.to === "escalation");

    expect({ keys: edges.map((edge) => `${edge.from}|${edge.to}|${edge.on}`).sort(), dashed: danglingEdge?.d !== "" && danglingEdge?.d !== undefined }).toEqual({
      keys: ["triage|done|success", "triage|escalation|escalated"],
      dashed: true,
    });
  });

  it("returns a drawn ghost|done|failed edge when ghost is undeclared", async () => {
    const orphanLine = markerLine({
      kind: "agent",
      entry: "a",
      nodeIds: ["a", "done"],
      edges: [
        ["a", "done", "success"],
        ["ghost", "done", "failed"],
      ],
    });

    const { edges } = await layoutWithElk(orphanLine);
    const orphanEdge = edges.find((edge) => edge.from === "ghost");

    expect({ keys: edges.map((edge) => `${edge.from}|${edge.to}|${edge.on}`).sort(), drawn: orphanEdge?.d !== "" && orphanEdge?.d !== undefined }).toEqual({
      keys: ["a|done|success", "ghost|done|failed"],
      drawn: true,
    });
  });

  it("returns kind self for the review -> review failed edge", async () => {
    const retryLine = markerLine({
      kind: "agent",
      entry: "review",
      nodeIds: ["review", "done"],
      edges: [
        ["review", "done", "success"],
        ["review", "review", "failed"],
      ],
    });

    const { edges } = await layoutWithElk(retryLine);

    expect(edges.find((edge) => edge.from === "review" && edge.to === "review")).toMatchObject({ kind: "self" });
  });

  it("returns kind back for the review -> write changes_requested edge", async () => {
    const revisionLine = markerLine({
      kind: "agent",
      entry: "write",
      nodeIds: ["write", "review", "done"],
      edges: [
        ["write", "review", "success"],
        ["review", "done", "success"],
        ["review", "write", "changes_requested"],
      ],
    });

    const { edges } = await layoutWithElk(revisionLine);

    expect(edges.find((edge) => edge.from === "review" && edge.to === "write")).toMatchObject({ kind: "back" });
  });

  it("wraps the 11-column feature-planning line so its exit sits a row below its entry", async () => {
    const { entry, exit } = featurePlanningDefinition;

    const { nodes } = await layoutWithElk(featurePlanningDefinition);
    const centreYOf = (id: string) => nodes.find((node) => node.id === id)?.y ?? 0;

    expect(centreYOf(exit) - centreYOf(entry)).toBeGreaterThan(60);
  });

  it("draws feature planning wider than tall in an 8:1 box and taller than wide in a 1:3 box", async () => {
    const shapeOf = async (boxAspect: number) => {
      const { contentBox } = await layoutWithElk(featurePlanningDefinition, undefined, { boxAspect });

      return contentBox.maxX / contentBox.maxY > 1 ? "wide" : "tall";
    };

    expect({ wideBox: await shapeOf(8), tallBox: await shapeOf(1 / 3) }).toEqual({ wideBox: "wide", tallBox: "tall" });
  });

  it("draws feature planning taller in a 600 px wide box than in a 3000 px wide one", async () => {
    const heightIn = async (boxWidth: number) => (await layoutWithElk(featurePlanningDefinition, undefined, { boxWidth })).contentBox.maxY;

    expect(await heightIn(600)).toBeGreaterThan(await heightIn(3000));
  });

  it("calls push to open-pr on the right-to-left row of feature planning a forward edge", async () => {
    const { edges } = await layoutWithElk(featurePlanningDefinition);

    const { kind } = edges.find((edge) => edgeKeyOf(edge) === "push|open-pr|always")!;

    expect(kind).toEqual("forward");
  });

  it("ends write's failed line on row 0's end bar, in write's own row", async () => {
    const { nodes, edges } = await layoutWithElk(featurePlanningDefinition);
    const endBar = nodes.find((node) => node.id === "row:0:exit")!;
    const failedLine = edges.find((edge) => edgeKeyOf(edge) === "write|done|failed")!;
    expect(isOnEnd(lastPointOf(failedLine.d), endBar, LINE_STOPS_SHORT_OF_END)).toBe(true);
  });

  it("ends feature planning's off-path lines at one end per row, 60 px per line", async () => {
    const { nodes } = await layoutWithElk(featurePlanningDefinition);

    expect(endsOf(nodes)).toEqual([
      { id: "row:0:exit", height: 180 },
      { id: "row:1:exit", height: 60 },
      { id: "row:2:exit", height: 180 },
    ]);
  });

  it("ends code review's two off-path lines at one 120 px end", async () => {
    const { nodes } = await layoutWithElk(singleReviewDefinition);

    expect(endsOf(nodes)).toEqual([{ id: "row:0:exit", height: 120 }]);
  });

  it("reserves a 112 px title box centred under the retrospective marker", async () => {
    const { nodes } = await layoutWithElk(implementationDefinition);
    const { x: centreX, y: centreY, height, titleBox } = nodes.find((node) => node.id === "retrospective")!;
    const { minX, minY, maxX } = titleBox ?? { minX: 0, minY: 0, maxX: 0 };

    expect({ width: maxX - minX, centre: (minX + maxX) / 2, startsBelow: minY >= centreY + height / 2 }).toEqual({ width: 112, centre: centreX, startsBelow: true });
  });
});
