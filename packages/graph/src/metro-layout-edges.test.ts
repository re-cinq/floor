import { describe, it, expect } from "vitest";
import { layoutMetro } from "./metro-layout";
import { edgeKeyOf } from "./metro/edge-key";
import { lineOf } from "./metro/bands.fixtures";
import type { GraphLayout } from "./layout";
import { cardOf, drawnKeysOf, isCrossing, isOverlapping, isTargetStub } from "./metro-layout.fixtures";

const WARNING_GAP = 8;
const WARNING_WIDTH = 144;
const WARNING_HEIGHT = 16;

function stationIdsOf({ nodes }: GraphLayout): string[] {
  return nodes.filter((node) => !isTargetStub(node)).map(({ id }) => id);
}

function stationsPerBandOf({ nodes }: GraphLayout): number[] {
  const counts = new Map<number, number>();
  nodes.forEach(({ y: top }) => counts.set(top, (counts.get(top) ?? 0) + 1));

  return [...counts.entries()].sort(([top], [bottom]) => top - bottom).map(([, count]) => count);
}

describe("layoutMetro edge cases", () => {
  const lineToUndeclared = lineOf("undeclared-target", ["intake", "done"], [
    { from: "intake", to: "done", on: "success" },
    { from: "intake", to: "archive", on: "rejected" },
  ]);

  const lineFromUndeclared = lineOf("undeclared-source", ["build", "done"], [
    { from: "build", to: "done", on: "success" },
    { from: "ghost", to: "done", on: "failed" },
  ]);

  it("draws a three-station line in 2 bands of 2 and 1 stations in a tall 0.3 box", async () => {
    const threeStationLine = lineOf("three", ["a", "b", "c"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
    ]);
    const layout = await layoutMetro(threeStationLine, undefined, { boxAspect: 0.3 });

    expect(stationsPerBandOf(layout)).toEqual([2, 1]);
  });

  it("draws a five-station line in 3 bands of 2, 2 and 1 stations in a tall 0.3 box", async () => {
    const ids = ["a", "b", "c", "d", "e"];
    const fiveStationLine = lineOf("five", ids, ids.slice(1).map((to, index) => ({ from: ids[index], to, on: "success" })));
    const layout = await layoutMetro(fiveStationLine, undefined, { boxAspect: 0.3 });

    expect(stationsPerBandOf(layout)).toEqual([2, 2, 1]);
  });

  it("lays out nothing when the line declares no stations", async () => {
    const { nodes, edges } = await layoutMetro(lineOf("empty", [], []));

    expect({ nodes, edges }).toEqual({ nodes: [], edges: [] });
  });

  it("draws the intake|archive|rejected line when archive is undeclared", async () => {
    expect(drawnKeysOf(await layoutMetro(lineToUndeclared, undefined, { boxAspect: 2 }))).toEqual(["intake|archive|rejected", "intake|done|success"]);
  });

  it("draws the ghost|done|failed line when ghost is undeclared", async () => {
    expect(drawnKeysOf(await layoutMetro(lineFromUndeclared, undefined, { boxAspect: 2 }))).toEqual(["build|done|success", "ghost|done|failed"]);
  });

  it("gives the archive stub one in port where the intake|archive|rejected line ends", async () => {
    const { nodes, edges } = await layoutMetro(lineToUndeclared, undefined, { boxAspect: 2 });
    const { ports } = nodes.find(isTargetStub) ?? { ports: [] };
    const rejected = edges.find((edge) => edgeKeyOf(edge) === "intake|archive|rejected");

    expect({
      ports: ports.map(({ edge, side }) => ({ edge, side })),
      endsAtPort: ports.some(({ x: pointX, y: pointY }) => rejected?.d.endsWith(`L ${pointX} ${pointY}`)),
    }).toEqual({ ports: [{ edge: "intake|archive|rejected", side: "in" }], endsAtPort: true });
  });

  it("gives the ghost source stub one out port where the ghost|done|failed line starts", async () => {
    const { nodes, edges } = await layoutMetro(lineFromUndeclared, undefined, { boxAspect: 2 });
    const { ports } = nodes.find(({ id }) => id.endsWith(":source-stub")) ?? { ports: [] };
    const failed = edges.find((edge) => edgeKeyOf(edge) === "ghost|done|failed");

    expect({
      ports: ports.map(({ edge, side }) => ({ edge, side })),
      startsAtPort: ports.some(({ x: pointX, y: pointY }) => failed?.d.startsWith(`M ${pointX} ${pointY}`)),
    }).toEqual({ ports: [{ edge: "ghost|done|failed", side: "out" }], startsAtPort: true });
  });

  it("keeps every stub's warning room free of lines and cards, and its line off the east side, for three undeclared targets", async () => {
    const lineToThreeStubs = lineOf("three-stubs", ["intake", "done"], [
      { from: "intake", to: "done", on: "success" },
      { from: "intake", to: "a", on: "first" },
      { from: "intake", to: "b", on: "second" },
      { from: "intake", to: "c", on: "third" },
    ]);
    const { nodes, edges } = await layoutMetro(lineToThreeStubs, undefined, { boxAspect: 2 });

    const stubs = nodes.filter(isTargetStub);
    const facts = stubs.map((stub) => {
      const room = { minX: stub.x + WARNING_GAP, maxX: stub.x + WARNING_GAP + WARNING_WIDTH, minY: stub.y, maxY: stub.y + WARNING_HEIGHT };
      const cards = nodes.filter((card) => card !== stub && isOverlapping(cardOf(card), room));

      return {
        stub: stub.id,
        throughWarning: [...edges.filter(({ d }) => isCrossing(d, room)).map(edgeKeyOf), ...cards.map(({ id }) => id)],
        arrivesFromEast: stub.ports.some(({ x: portX }) => portX > stub.x),
      };
    });

    expect(facts).toEqual(stubs.map(({ id }) => ({ stub: id, throughWarning: [], arrivesFromEast: false })));
  });

  it("draws every line and every declared station when the entry is undeclared", async () => {
    const lineWithGhostEntry = { ...lineOf("ghost-entry", ["triage", "fix", "ship"], [
      { from: "triage", to: "fix", on: "success" },
      { from: "fix", to: "ship", on: "success" },
      { from: "triage", to: "ship", on: "skipped" },
    ]), entry: "nope" };
    const layout = await layoutMetro(lineWithGhostEntry, undefined, { boxAspect: 2 });

    expect({
      stations: stationIdsOf(layout).sort(),
      drawn: drawnKeysOf(layout),
    }).toEqual({
      stations: ["fix", "ship", "triage"],
      drawn: ["fix|ship|success", "triage|fix|success", "triage|ship|skipped"],
    });
  });

  it("draws every line of a six-station main path with eleven undeclared targets", async () => {
    const mainIds = ["s1", "s2", "s3", "s4", "s5", "s6"];
    const mainHops = mainIds.slice(1).map((to, index) => ({ from: mainIds[index], to, on: "success" }));
    const sideHops = Array.from({ length: 11 }, (unused, index) => ({ from: "s3", to: `ghost${index}`, on: `miss${index}` }));
    const crowded = lineOf("crowded", mainIds, [...mainHops, ...sideHops]);

    expect(drawnKeysOf(await layoutMetro(crowded, undefined, { boxAspect: 1 })).length).toEqual(mainHops.length + sideHops.length);
  }, 20_000);

  it("refuses with no room for the a|b|o4 label when 20 outcomes join a to b", async () => {
    const outcomes = Array.from({ length: 20 }, (unused, index) => ({ from: "a", to: "b", on: `o${index}-${"y".repeat(30)}` }));

    await expect(layoutMetro(lineOf("bundled", ["a", "b"], outcomes))).rejects.toThrow(
      new Error(`Line a|b|o4-${"y".repeat(30)} has no room for its label`),
    );
  });

  it("marks the self line on b as back", async () => {
    const selfLine = { from: "b", to: "b", on: "failed" };
    const { edges } = await layoutMetro(lineOf("self-kind", ["a", "b", "c"], [
      { from: "a", to: "b", on: "success" },
      { from: "b", to: "c", on: "success" },
      selfLine,
    ]));

    expect(edges.filter((edge) => edgeKeyOf(edge) === edgeKeyOf(selfLine)).map(({ kind }) => kind)).toEqual(["back"]);
  });
});
