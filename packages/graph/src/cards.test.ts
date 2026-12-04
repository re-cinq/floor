import { describe, it, expect } from "vitest";
import { cardsOf, edgeLabelOf, labelSizesOf, sourceStubIdOf, targetStubIdOf } from "./cards";
import type { AssemblyLineDefinition } from "./assembly-line-definition";
import { singleReviewDefinition, implementationDefinition } from "./definition.fixtures";
import { nodeTitle } from "./node-tooltip";
import { markerLine } from "./metro/line.fixtures";

describe("cardsOf", () => {
  it("returns a 14x14 card with the target stub id for write -> ghost when no station declares ghost", () => {
    const undeclaredTargetLine = markerLine({
      kind: "agent",
      entry: "write",
      exit: "done",
      nodeIds: ["write", "done"],
      edges: [
        ["write", "done", "success"],
        ["write", "ghost", "failed"],
      ],
    });

    const cards = cardsOf(undeclaredTargetLine);

    expect(cards.filter(({ id }) => id === targetStubIdOf({ from: "write", to: "ghost", on: "failed" }))).toEqual([
      { id: "write|ghost|failed:stub", width: 14, height: 14 },
    ]);
  });

  it("returns a 14x14 card with the source stub id for ghost -> done when no station declares ghost", () => {
    const undeclaredSourceLine = markerLine({
      kind: "agent",
      entry: "write",
      exit: "done",
      nodeIds: ["write", "done"],
      edges: [
        ["write", "done", "success"],
        ["ghost", "done", "failed"],
      ],
    });

    const cards = cardsOf(undeclaredSourceLine);

    expect(cards.filter(({ id }) => id === sourceStubIdOf({ from: "ghost", to: "done", on: "failed" }))).toEqual([
      { id: "ghost|done|failed:source-stub", width: 14, height: 14 },
    ]);
  });

  it("returns only the cards of review and done when the failed review -> done line leaves the main path", () => {
    const branchingLine = markerLine({
      kind: "agent",
      entry: "review",
      exit: "done",
      nodeIds: ["review", "done"],
      edges: [
        ["review", "done", "success"],
        ["review", "done", "failed"],
      ],
    });

    expect(cardsOf(branchingLine).map(({ id }) => id)).toEqual(["review", "done"]);
  });

  it("returns a single 140x60 card for a single-station line", () => {
    const singleStationLine = markerLine({ kind: "agent", entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    expect(cardsOf(singleStationLine)).toEqual([{ id: "review", width: 140, height: 60 }]);
  });

  it("returns a 160x92 card for a single-station line given a 160x92 size", () => {
    const singleStationLine = markerLine({ kind: "agent", entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    expect(cardsOf(singleStationLine, { width: 160, height: 92 })).toEqual([{ id: "review", width: 160, height: 92 }]);
  });

  it("returns the 22x60 card with a 56x16 title for a marker named review", () => {
    const markerReviewLine = markerLine({ entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    expect(cardsOf(markerReviewLine)).toEqual([{ id: "review", width: 22, height: 60, title: { width: 56, height: 16 } }]);
  });

  it("returns a card without a title key for an agent station", () => {
    const agentLine = markerLine({ kind: "agent", entry: "review", exit: "review", nodeIds: ["review"], edges: [] });

    const [card] = cardsOf(agentLine);

    expect(Object.keys(card)).toEqual(["id", "width", "height"]);
  });

  it("sizes the done marker 22x60 and the review agent 216x60 for the code-review line at 216x60", () => {
    const cards = cardsOf(singleReviewDefinition, { width: 216, height: 60 });

    expect(
      cards.filter(({ id }) => id === "review" || id === "done").map(({ id, width, height }) => ({ id, width, height })),
    ).toEqual([
      { id: "review", width: 216, height: 60 },
      { id: "done", width: 22, height: 60 },
    ]);
  });

  it("sizes write 216, the long-id station 300 and the done marker 22 when widthOf names each card", () => {
    const mixedLine: AssemblyLineDefinition = {
      ...markerLine({ entry: "write", nodeIds: [], edges: [] }),
      nodes: [
        { id: "write", type: "agent" },
        { id: "a-very-long-station-id", type: "agent" },
        { id: "done", type: "marker" },
      ],
      edges: [
        { from: "write", to: "a-very-long-station-id", on: "success" },
        { from: "a-very-long-station-id", to: "done", on: "success" },
      ],
    };

    const cards = cardsOf(mixedLine, { width: 216, height: 60, widthOf: (id) => (id === "write" ? 216 : 300) });

    expect(cards.map(({ id, width }) => ({ id, width }))).toEqual([
      { id: "write", width: 216 },
      { id: "a-very-long-station-id", width: 300 },
      { id: "done", width: 22 },
    ]);
  });

  it("turns the pass-through push station into a stop card of its title width and 46 high when compactStops is on", () => {
    const stopWidth = Math.max(32, Math.ceil(nodeTitle("push").length * 6.8 + 10));

    const cards = cardsOf(implementationDefinition, { width: 216, height: 60 }, { compactStops: true });

    expect(cards.find(({ id }) => id === "push")).toEqual({ id: "push", width: stopWidth, height: 46 });
  });
});

describe("edgeLabelOf", () => {
  it("returns a 58x16 success label for write -> done on success", () => {
    expect(edgeLabelOf({ from: "write", to: "done", on: "success" })).toEqual({ text: "success", width: 58, height: 16 });
  });

  it.each([
    { width: 109, text: "failed · max 1", limitNames: "iterationMax 1", limits: { iterationMax: 1 } },
    { width: 189, text: "failed · max 1 unattended", limitNames: "unattendedMax 1", limits: { unattendedMax: 1 } },
    { width: 247, text: "failed · max 5 · max 1 unattended", limitNames: "iterationMax 5 and unattendedMax 1", limits: { iterationMax: 5, unattendedMax: 1 } },
  ])("returns a $width x 16 '$text' label for review -> review on failed with $limitNames", ({ width, text, limits }) => {
    expect(edgeLabelOf({ from: "review", to: "review", on: "failed", ...limits })).toEqual({ text, width, height: 16 });
  });
});

describe("labelSizesOf", () => {
  it("widens the a|fix|failed label box when the run took it twice", () => {
    const loopLine = markerLine({
      entry: "a",
      nodeIds: ["a", "fix"],
      edges: [
        ["a", "fix", "failed"],
        ["fix", "a", "always"],
      ],
    });

    const labelWidthOf = (takenCounts?: ReadonlyMap<string, number>) => labelSizesOf(loopLine, { takenCounts }).get("a|fix|failed")?.width ?? 0;

    expect(labelWidthOf(new Map([["a|fix|failed", 2]]))).toBeGreaterThan(labelWidthOf());
  });
});
