import { describe, it, expect } from "vitest";
import { layoutMetro } from "./metro-layout";
import { lineOf } from "./metro/bands.fixtures";
import { markerLine } from "./metro/line.fixtures";
import { isTargetStub } from "./metro-layout.fixtures";

const MARGIN = 16;
const WARNING_GAP = 8;
const WARNING_WIDTH = 144;

describe("layoutMetro content box", () => {
  it("reaches 16 px past the title boxes on both sides when the end markers have 8-character titles", async () => {
    const line = markerLine({ entry: "approved", exit: "released", nodeIds: ["approved", "released"], edges: [["approved", "released", "success"]] });

    const { nodes, contentBox } = await layoutMetro(line);
    const titleBoxes = nodes.flatMap(({ titleBox }) => (titleBox ? [titleBox] : []));

    expect({ minX: contentBox.minX, maxX: contentBox.maxX }).toEqual({
      minX: Math.min(...titleBoxes.map(({ minX }) => minX)) - MARGIN,
      maxX: Math.max(...titleBoxes.map(({ maxX }) => maxX)) + MARGIN,
    });
  });

  it("reaches 16 px past the east end of the warning room of the easternmost stub", async () => {
    const line = lineOf("stub-line", ["intake"], [{ from: "intake", to: "archive", on: "rejected" }]);

    const { nodes, contentBox } = await layoutMetro(line);
    const stub = nodes.find(isTargetStub);

    expect(contentBox.maxX).toEqual((stub?.x ?? 0) + WARNING_GAP + WARNING_WIDTH + MARGIN);
  });
});
