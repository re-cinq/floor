import { describe, it, expect } from "vitest";
import { getNextTransition } from "./transition.js";
import { postOrFail, selfRetry, visit } from "./transition.fixtures.js";

describe("getNextTransition when the last visit allowed by maxNodes opens no other visit", () => {
  it.each([
    {
      ending: "finishes the run",
      lastStep: "analyze success leads to the exit as visit 2 of 2",
      line: selfRetry,
      visits: [visit("analyze", 1, "failed"), visit("analyze", 2, "success")],
      maxNodes: 2,
      expected: { kind: "finish" },
    },
    {
      ending: "ends the run as failed",
      lastStep: "post failed leads to the fail node as visit 1 of 1",
      line: postOrFail,
      visits: [visit("post", 1, "failed")],
      maxNodes: 1,
      expected: { kind: "halt", outcome: "failed", reason: 'AssemblyLine post-or-fail: node "post" reported "failed"' },
    },
    {
      ending: "ends the run as iteration_max",
      lastStep: "analyze failed finds its retry edge spent as visit 2 of 2",
      line: selfRetry,
      visits: [visit("analyze", 1, "failed"), visit("analyze", 2, "failed")],
      maxNodes: 2,
      expected: {
        kind: "halt",
        outcome: "iteration_max",
        reason: 'AssemblyLine feature-planning: node "analyze" failed — the analyze->analyze retry budget (1) is spent',
      },
    },
  ])("$ending when $lastStep", ({ line, visits, maxNodes, expected }) => {
    expect(getNextTransition(line, visits, maxNodes)).toEqual(expected);
  });
});
