import { describe, expect, it } from "vitest";
import { agentOutcomes, readAgentVerdict } from "./agent-verdict.js";

describe("agentOutcomes", () => {
  it("appends failed when a station lists only success, and readAgentVerdict accepts failed without a malformed error", () => {
    const outcomes = ["success"] as const;

    expect({
      accepted: agentOutcomes(outcomes),
      verdict: readAgentVerdict("LORE_NODE_RESULT: failed", outcomes),
      jsonVerdict: readAgentVerdict('LORE_NODE_RESULT: {"outcome":"failed","produced":{"note":"stopped"}}', outcomes),
    }).toEqual({
      accepted: ["success", "failed"],
      verdict: { outcome: "failed", produced: {}, spoke: "marker" },
      jsonVerdict: { outcome: "failed", produced: { note: "stopped" }, spoke: "marker" },
    });
  });

  it("keeps outcomes unchanged without duplicating failed when the station already lists failed", () => {
    const outcomes = ["success", "failed"] as const;

    expect(agentOutcomes(outcomes)).toEqual(["success", "failed"]);
  });
});
