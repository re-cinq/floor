import { describe, it, expect } from "vitest";
import { getNextTransition, type NodeVisit, type WalkGraph } from "./transition.js";
import { fanLine, retriedFan, source, succeededBranches, visit } from "./transition.fixtures.js";

const skippableFan: WalkGraph = {
  ...fanLine,
  edges: [...fanLine.edges, { from: "sections", to: "done", on: "skipped" }],
};

const unlisted = visit("sections", 1, "success");

const unlistedSecondRound: NodeVisit[] = [
  source(2),
  ...succeededBranches(2),
  visit("assemble", 1, "changes_requested"),
  visit("sections", 2, "success"),
];

describe("getNextTransition after a fan-out source that reports success with no list", () => {
  it("launches the join at iteration 1 and no branch", () => {
    expect(getNextTransition(fanLine, [unlisted])).toEqual({ kind: "launch", nodeId: "assemble", iteration: 1 });
  });

  it("launches the join at iteration 2 when the second round has no list", () => {
    expect(getNextTransition({ ...retriedFan, entry: "sections" }, unlistedSecondRound)).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 2,
    });
  });

  it("finishes the run once the join after the unlisted source succeeds", () => {
    expect(getNextTransition(fanLine, [unlisted, visit("assemble", 1, "success")])).toEqual({ kind: "finish" });
  });

  it("takes the skipped edge to the exit when the source reports skipped with no list", () => {
    expect(getNextTransition(skippableFan, [visit("sections", 1, "skipped")])).toEqual({ kind: "finish" });
  });
});
