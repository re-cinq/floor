import { describe, it, expect } from "vitest";
import { getNextTransition, type NodeVisit, type WalkGraph } from "./transition.js";
import { branch, listedAfterRetries, retriedFan, source, succeededBranches, visit } from "./transition.fixtures.js";

const ceilingReached = (maxNodes: number) => ({
  kind: "halt",
  outcome: "error",
  reason: `AssemblyLine fan: maxNodes (${maxNodes}) reached without hitting exit or a person acting`,
});

const round = (iteration: number): NodeVisit[] => [
  source(2, iteration),
  ...succeededBranches(2, iteration),
  visit("assemble", iteration, "changes_requested"),
];

const rounds = (first: number, count: number): NodeVisit[] =>
  Array.from({ length: count }, (unused, index) => round(first + index)).flat();

describe("getNextTransition counting a fan-out toward the node ceiling", () => {
  it("launches the join after 250 branches all succeeded", () => {
    const visits = [source(250), ...succeededBranches(250)];

    expect(getNextTransition(retriedFan, [visit("prep", 1, "success"), ...visits])).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 1,
    });
  });

  it("launches the join when 198 visits and one fan-out of 3 branches make 199", () => {
    const visits = [...listedAfterRetries(197, 3), ...succeededBranches(3, 197)];

    expect(getNextTransition(retriedFan, visits)).toEqual({ kind: "launch", nodeId: "assemble", iteration: 197 });
  });

  it("halts on maxNodes when 199 visits and one fan-out of 3 branches make 200", () => {
    const visits = [...listedAfterRetries(198, 3), ...succeededBranches(3, 198)];

    expect(getNextTransition(retriedFan, visits)).toEqual(ceilingReached(200));
  });

  it("ends the run as failed when 1 of 250 branches failed", () => {
    const visits = [visit("prep", 1, "success"), source(250), ...succeededBranches(249), branch(249, "failed")];

    expect(getNextTransition(retriedFan, visits)).toEqual({
      kind: "halt",
      outcome: "failed",
      reason: 'AssemblyLine fan: node "write" reported "failed"',
    });
  });

  it("halts a machine loop through a fan-out at its 200th counted visit, not its 199th", () => {
    const loop: WalkGraph = { ...retriedFan, entry: "sections" };
    const listed = [...rounds(1, 66), source(2, 67)];

    expect([
      getNextTransition(loop, listed),
      getNextTransition(loop, [...listed, ...succeededBranches(2, 67)]),
    ]).toEqual([{ kind: "launch-many", nodeId: "write", iteration: 67, branches: [0, 1] }, ceilingReached(200)]);
  });

  it("halts 200 counted visits after a hand start that follows a fan-out of 2 branches", () => {
    const loop: WalkGraph = { ...retriedFan, entry: "sections" };
    const [handStarted, ...rest] = rounds(2, 67);
    const visits = [...round(1), { ...handStarted!, requestedBy: "maintainer" }, ...rest];

    expect(getNextTransition(loop, visits)).toEqual(ceilingReached(200));
  });

  it("counts an empty pass as 1 visit, halting at maxNodes 2 after the source", () => {
    expect(getNextTransition({ ...retriedFan, entry: "sections" }, [source(0)], 2)).toEqual(ceilingReached(2));
  });

  it("restarts the count at a fan-out of 2 branches whose body is a human station", () => {
    const humanBody: WalkGraph = { ...retriedFan, entry: "sections", nodes: [{ id: "write", kind: "human" }] };

    expect(getNextTransition(humanBody, [source(2), ...succeededBranches(2)], 1)).toEqual({
      kind: "launch",
      nodeId: "assemble",
      iteration: 1,
    });
  });
});
