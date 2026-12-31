import { describe, expect, it } from "vitest";
import { TRIAGE_AGENT, linesAndRefusalsOf, pipelineYaml } from "./collection.fixtures.js";

describe("collectionOverlay, a station with outcomes []", () => {
  it("refuses triage/pipeline.yaml, naming outcomes, and imports no line", () => {
    const mute = pipelineYaml("triage", "triager").replace("    outcomes:\n      - success\n      - failed\n", "    outcomes: []\n");

    expect(linesAndRefusalsOf({ "triage/pipeline.yaml": mute, "triage/agents/triager.md": TRIAGE_AGENT })).toEqual({
      lines: [],
      refused: [{ path: "triage/pipeline.yaml", reason: expect.stringContaining("outcomes") }],
    });
  });
});
