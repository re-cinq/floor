import { describe, it, expect } from "vitest";
import { getNextTransition, type NodeVisit, type WalkGraph } from "./transition.js";
import { listedAfterRetries, retriedFan, source, succeededBranches, visit } from "./transition.fixtures.js";

const fanFromStart: WalkGraph = { ...retriedFan, entry: "sections" };

const emptySecondRound: NodeVisit[] = [
  source(2),
  ...succeededBranches(2),
  visit("assemble", 1, "changes_requested"),
  source(0, 2),
];

describe("getNextTransition numbering the pass over an empty list", () => {
  it("launches the join at iteration 2 when the source listed nothing on iteration 2", () => {
    expect(getNextTransition(retriedFan, listedAfterRetries(2, 0))).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 2,
    });
  });

  it("launches the join at iteration 2 when the second round lists nothing", () => {
    expect(getNextTransition(fanFromStart, emptySecondRound)).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 2,
    });
  });

  it("fans out at iteration 3 in the round after an empty second round", () => {
    const visits = [...emptySecondRound, visit("assemble", 2, "changes_requested"), source(2, 3)];

    expect(getNextTransition(fanFromStart, visits)).toEqual({
      kind: "launch-many",
      nodeId: "write",
      iteration: 3,
      branches: [0, 1],
    });
  });

  it("launches the join at iteration 1 when the empty pass takes a budgeted edge on iteration 2", () => {
    const budgeted: WalkGraph = {
      ...retriedFan,
      edges: retriedFan.edges.map((edge) => (edge.from === "sections" ? { ...edge, iterationMax: 3 } : edge)),
    };

    expect(getNextTransition(budgeted, listedAfterRetries(2, 0))).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 1,
    });
  });

  it("fans out at iteration 3 when a hand start follows an empty pass on iteration 2", () => {
    const visits = [
      ...listedAfterRetries(2, 0),
      visit("assemble", 2, "success"),
      { ...source(2, 3), requestedBy: "maintainer" },
    ];

    expect(getNextTransition(retriedFan, visits)).toEqual({
      kind: "launch-many",
      nodeId: "write",
      iteration: 3,
      branches: [0, 1],
    });
  });
});
