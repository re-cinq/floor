import { describe, it, expect } from "vitest";
import { layoutMetro } from "./metro-layout";
import type { GraphLayout } from "./layout";
import { linesThroughTitles } from "./layout-geometry";
import { markerLine } from "./metro/line.fixtures";
import { cardOf, isOverlapping } from "./metro-layout.fixtures";

function titleFactsOf(layout: GraphLayout) {
  const { nodes, edges } = layout;
  const titled = nodes.flatMap(({ id, titleBox }) => (titleBox ? [{ id, titleBox }] : []));

  return {
    linesThroughTitles: linesThroughTitles(layout),
    cardsOverTitles: titled.flatMap(({ id, titleBox }) => nodes.filter((card) => card.id !== id && isOverlapping(cardOf(card), titleBox)).map((card) => ({ card: card.id, title: id }))),
    labelsOverTitles: titled.flatMap(({ id, titleBox }) => edges.filter(({ labelBox }) => isOverlapping(labelBox, titleBox)).map(({ from, to }) => ({ label: `${from}|${to}`, title: id }))),
  };
}

function titleOffsetsOf({ nodes }: GraphLayout) {
  return nodes
    .map(({ id, x: centreX, y: centreY, titleBox }) => ({ id, offsets: titleBox && { minX: titleBox.minX - centreX, maxX: titleBox.maxX - centreX, minY: titleBox.minY - centreY, maxY: titleBox.maxY - centreY } }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

describe("layoutMetro titles", () => {
  it.each([1, 2, 4])("keeps lines, cards and labels off every title when two markers are joined at boxAspect %i", async (boxAspect) => {
    const markers = markerLine({ entry: "start", nodeIds: ["start", "done"], edges: [["start", "done", "ok"]] });

    expect(titleFactsOf(await layoutMetro(markers, undefined, { boxAspect }))).toEqual({ linesThroughTitles: [], cardsOverTitles: [], labelsOverTitles: [] });
  });

  it.each([1, 2, 4])("keeps labels off every title when a side station links back to a main station at boxAspect %i", async (boxAspect) => {
    const sideBack = markerLine({
      entry: "start",
      nodeIds: ["start", "b", "done", "side"],
      edges: [["start", "b", "ok"], ["b", "done", "ok"], ["b", "side", "fail"], ["side", "b", "ok"]],
    });

    expect(titleFactsOf(await layoutMetro(sideBack, undefined, { boxAspect }))).toEqual({ linesThroughTitles: [], cardsOverTitles: [], labelsOverTitles: [] });
  });

  it("keeps labels off every title when two neighbouring stations carry self lines beside a skip line at boxAspect 1", async () => {
    const selfLines = markerLine({
      entry: "start",
      nodeIds: ["start", "n0", "n1", "n2", "n3", "done"],
      edges: [["start", "n0", "ok"], ["n0", "n1", "ok"], ["n1", "n2", "ok"], ["n2", "n3", "ok"], ["n3", "done", "ok"], ["n2", "n2", "again"], ["n3", "n3", "retry"], ["n0", "n3", "skip"]],
    });

    expect(titleFactsOf(await layoutMetro(selfLines, undefined, { boxAspect: 1 }))).toEqual({ linesThroughTitles: [], cardsOverTitles: [], labelsOverTitles: [] });
  });

  it("puts titles 48, 56 and 40 wide and 16 tall below write, review and done markers, 35 under their centres", async () => {
    const markers = markerLine({ entry: "write", nodeIds: ["write", "review", "done"], edges: [["write", "review", "success"], ["review", "done", "success"]] });

    expect(titleOffsetsOf(await layoutMetro(markers))).toEqual([
      { id: "done", offsets: { minX: -20, maxX: 20, minY: 35, maxY: 51 } },
      { id: "review", offsets: { minX: -28, maxX: 28, minY: 35, maxY: 51 } },
      { id: "write", offsets: { minX: -24, maxX: 24, minY: 35, maxY: 51 } },
    ]);
  });
});
