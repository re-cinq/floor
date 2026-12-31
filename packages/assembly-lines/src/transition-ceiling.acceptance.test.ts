import { describe, expect, it } from "vitest";
import { getNextTransition, type NodeVisit, type WalkGraph } from "./transition.js";
import { visit } from "./transition.fixtures.js";

const UNATTENDED_CEILING = 200;

const ceilingLoop: WalkGraph = {
  name: "ceiling-loop",
  entry: "step",
  exit: "done",
  fail: "failed",
  nodes: [
    { id: "step", kind: "agent" },
    { id: "done" },
    { id: "failed" },
  ],
  edges: [
    { from: "step", to: "step", on: "retry" },
    { from: "step", to: "done", on: "success" },
    { from: "step", to: "failed", on: "failed" },
  ],
};

function priorUnattendedVisits(count: number): NodeVisit[] {
  return [...Array(count).keys()].map((index) => visit("step", index + 1, "retry"));
}

describe("getNextTransition at the 200-visit unattended ceiling", () => {
  it("finishes when the 200th unattended visit leads to the exit, while halting with error on a middle node and awaiting an open visit", () => {
    const prior = priorUnattendedVisits(UNATTENDED_CEILING - 1);

    expect([
      getNextTransition(ceilingLoop, [...prior, visit("step", UNATTENDED_CEILING, "success")]),
      getNextTransition(ceilingLoop, [...prior, visit("step", UNATTENDED_CEILING, "retry")]),
      getNextTransition(ceilingLoop, [...prior, visit("step", UNATTENDED_CEILING, null)]),
    ]).toMatchObject([
      { kind: "finish" },
      { kind: "halt", outcome: "error" },
      { kind: "await" },
    ]);
  });

  it("halts with outcome failed when the 200th unattended visit leads to the fail node", () => {
    const prior = priorUnattendedVisits(UNATTENDED_CEILING - 1);

    expect(getNextTransition(ceilingLoop, [...prior, visit("step", UNATTENDED_CEILING, "failed")])).toEqual({
      kind: "halt",
      outcome: "failed",
      reason: 'AssemblyLine ceiling-loop: node "step" reported "failed"',
    });
  });
});

describe("getNextTransition at the unattended ceiling when the next step is a fan-out", () => {
  const fanAtCeiling: WalkGraph = {
    ...ceilingLoop,
    fans: [{ source: "step", body: "write" }],
    edges: [{ from: "step", to: "write", on: "success" }, ...ceilingLoop.edges],
  };

  it("halts with error rather than launching the branches, since a fan-out opens further visits", () => {
    const sourceVisit: NodeVisit = { ...visit("step", 1, "success"), branches: 3 };

    expect(getNextTransition(fanAtCeiling, [sourceVisit], 1)).toMatchObject({ kind: "halt", outcome: "error" });
  });
});
