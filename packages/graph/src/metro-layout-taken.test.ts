import { describe, expect, it } from "vitest";
import { edgeLabelOf } from "./elk-graph";
import { layoutMetro } from "./metro-layout";
import { lineOf } from "./metro/bands.fixtures";
import { edgeKeyOf } from "./metro/edge-key";

const hop = { from: "a", to: "b", on: "success" };
const threeStationLine = lineOf("straight", ["a", "b", "c"], [
  hop,
  { from: "b", to: "c", on: "success" },
]);

async function hopLabelWidthWhenTaken(count: number): Promise<number> {
  const { edges } = await layoutMetro(threeStationLine, undefined, { takenCounts: new Map([[edgeKeyOf(hop), count]]) });
  const { labelBox } = edges.filter((edge) => edgeKeyOf(edge) === edgeKeyOf(hop))[0];

  return labelBox.maxX - labelBox.minX;
}

describe("layoutMetro with taken counts", () => {
  it("gives a|b|success a label box as wide as its label when the line was taken 12 times", async () => {
    expect(await hopLabelWidthWhenTaken(12)).toEqual(edgeLabelOf(hop, 12).width);
  });

  it("places the label of a|b|success as wide as its counted label when the line was taken 123456 times", async () => {
    expect(await hopLabelWidthWhenTaken(123456)).toEqual(edgeLabelOf(hop, 123456).width);
  });

  it("gives b|s|failure and s|b|success label boxes as long as their counted labels when each was taken 123456 times", async () => {
    const out = { from: "b", to: "s", on: "failure" };
    const back = { from: "s", to: "b", on: "success" };
    const bundled = lineOf("bundled-side", ["a", "b", "c", "s"], [hop, { from: "b", to: "c", on: "success" }, out, back]);
    const takenCounts = new Map([[edgeKeyOf(out), 123456], [edgeKeyOf(back), 123456]]);
    const { edges } = await layoutMetro(bundled, undefined, { takenCounts });

    const lengthOf = (line: typeof out): number => {
      const { labelBox } = edges.filter((edge) => edgeKeyOf(edge) === edgeKeyOf(line))[0];

      return Math.max(labelBox.maxX - labelBox.minX, labelBox.maxY - labelBox.minY);
    };

    expect([lengthOf(out), lengthOf(back)]).toEqual([edgeLabelOf(out, 123456).width, edgeLabelOf(back, 123456).width]);
  });
});
