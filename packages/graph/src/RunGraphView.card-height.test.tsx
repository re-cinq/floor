// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import RunGraphView from "./RunGraphView";
import { renderGraph } from "./run-graph.test-helpers";
import { singleReviewDefinition } from "./definition.fixtures";

describe("RunGraphView card height", () => {
  it("draws every station card 72 tall, as the layout routed its lines to", async () => {
    const { container } = await renderGraph(<RunGraphView definition={singleReviewDefinition} />);
    const boxHeights = [...container.querySelectorAll("[data-shape='card']")].map((card) => card.querySelector("rect")?.getAttribute("height"));

    expect(boxHeights).toEqual(["72"]);
  });
});
