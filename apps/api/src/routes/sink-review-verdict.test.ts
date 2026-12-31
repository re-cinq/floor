import { describe, expect, it } from "vitest";
import type { LineBody, StationBody } from "@floor/store";
import { setupTestServer } from "../test-server.js";
import { visitAfterSink } from "./sink-fixtures.js";

const floor = setupTestServer();

const REVIEW_LINE: LineBody = {
  entry: "review",
  exit: "done",
  args: {},
  nodes: [{ id: "review", station: "review" }, { id: "done" }],
  edges: [{ from: "review", to: "done", on: "approved" }],
};

const REVIEWER = { settings: { model: "claude-sonnet-5", prompt: "Review it.", image: "img:1", timeoutMinutes: 20 } };

async function reportAfterSaying(resultText: string, outcomes: string[], produces: StationBody["produces"] = []) {
  const station: StationBody = { kind: "agent", agentDefinition: "reviewer", outcomes, needs: [], produces };
  const events = [
    { type: "result", result: resultText, is_error: false, total_cost_usd: 0.1, num_turns: 1 },
    { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 },
  ];
  const { visit } = await visitAfterSink(floor, { line: { id: "review", body: REVIEW_LINE }, station, agentName: "reviewer", agent: REVIEWER, events });

  return visit!.report;
}

describe("POST /station-runs/:id/sink, a REVIEW_RESULT: CHANGES_REQUESTED verdict", () => {
  it("reports changes_requested when the station lists approved and changes_requested", async () => {
    const report = await reportAfterSaying("Two findings.\nREVIEW_RESULT: CHANGES_REQUESTED", ["approved", "changes_requested"]);

    expect(report).toMatchObject({ outcome: "changes_requested" });
  });

  it("fails the visit, naming changes_requested and the listed approved, when the station does not list changes_requested", async () => {
    const report = await reportAfterSaying("Two findings.\nREVIEW_RESULT: CHANGES_REQUESTED", ["approved"]);

    expect(report).toMatchObject({ outcome: "failed", error: expect.stringMatching(/changes_requested\b.*\bapproved\b/) });
  });

  it("fails the visit naming the unlisted changes_requested, not the missing file notes, when the file was never written", async () => {
    const report = await reportAfterSaying("REVIEW_RESULT: CHANGES_REQUESTED", ["approved"], [{ name: "notes", kind: "file", path: "notes.md" }]);

    expect(report).toMatchObject({ outcome: "failed", error: expect.stringMatching(/changes_requested\b.*\bapproved\b/) });
  });

  it("reports approved from a LORE_NODE_RESULT line that follows the unlisted CHANGES_REQUESTED verdict", async () => {
    const report = await reportAfterSaying("REVIEW_RESULT: CHANGES_REQUESTED\nLORE_NODE_RESULT: approved", ["approved"]);

    expect(report).toMatchObject({ outcome: "approved" });
  });
});
