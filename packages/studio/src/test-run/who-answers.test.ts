import { describe, expect, it } from "vitest";
import type { TestLine } from "./test-line.js";
import { reviewLoopLine } from "./test-run.fixtures.js";
import { whoAnswersOf } from "./who-answers.js";

const writerOnlyLine: TestLine = {
  ...reviewLoopLine,
  body: { ...reviewLoopLine.body, nodes: [{ id: "write", station: "draft-writer" }] },
};

describe("whoAnswersOf", () => {
  it("answers claude with no model for an agent station whose settings name no model", () => {
    const agentSettings = new Map([["draft-writer", {}]]);

    expect(whoAnswersOf(writerOnlyLine, agentSettings)).toEqual([
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude" } },
    ]);
  });

  it("skips terminal done and ghost-node, whose station ghost the line does not have", () => {
    const line: TestLine = {
      ...writerOnlyLine,
      body: { ...writerOnlyLine.body, nodes: [{ id: "write", station: "draft-writer" }, { id: "ghost-node", station: "ghost" }, { id: "done" }] },
    };

    expect(whoAnswersOf(line, new Map([["draft-writer", {}]]))).toEqual([
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude" } },
    ]);
  });

  it("answers an agent, a worker and a person for write, publish and review, in node order", () => {
    const line: TestLine = {
      id: "mixed",
      body: {
        ...reviewLoopLine.body,
        nodes: [{ id: "write", station: "draft-writer" }, { id: "publish", station: "publisher" }, { id: "review", station: "reviewer" }],
      },
      stations: new Map([
        ["draft-writer", { kind: "agent", agentDefinition: "draft-writer", outcomes: ["success"], needs: [], produces: [] }],
        ["publisher", { kind: "service", outcomes: ["success"], needs: [], produces: [] }],
        ["reviewer", { kind: "human", outcomes: ["approved"], needs: [], produces: [] }],
      ]),
    };

    expect(whoAnswersOf(line, new Map([["draft-writer", { model: "gpt-5" }]]))).toEqual([
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "codex", model: "gpt-5" } },
      { nodeId: "publish", stationId: "publisher", answeredBy: { kind: "worker", tag: "station:publisher" } },
      { nodeId: "review", stationId: "reviewer", answeredBy: { kind: "person" } },
    ]);
  });

  it("answers the model of definition writer-agent for station draft-writer, which names that definition", () => {
    const line: TestLine = {
      ...writerOnlyLine,
      stations: new Map([["draft-writer", { kind: "agent", agentDefinition: "writer-agent", outcomes: ["success"], needs: [], produces: [] }]]),
    };

    expect(whoAnswersOf(line, new Map([["writer-agent", { model: "gpt-5" }]]))).toEqual([
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "codex", model: "gpt-5" } },
    ]);
  });

  it("answers claude with no model for an agent station naming no definition, though the agent settings hold draft-writer with gpt-5", () => {
    const line: TestLine = {
      ...writerOnlyLine,
      stations: new Map([["draft-writer", { kind: "agent", outcomes: ["success"], needs: [], produces: [] }]]),
    };

    expect(whoAnswersOf(line, new Map([["draft-writer", { model: "gpt-5" }]]))).toEqual([
      { nodeId: "write", stationId: "draft-writer", answeredBy: { kind: "agent", vendor: "claude" } },
    ]);
  });

  it("skips ghost-node, whose station ghost the line lacks, though the agent settings have a ghost entry", () => {
    const line: TestLine = {
      ...writerOnlyLine,
      body: { ...writerOnlyLine.body, nodes: [{ id: "ghost-node", station: "ghost" }] },
    };

    expect(whoAnswersOf(line, new Map([["ghost", { model: "gpt-5" }]]))).toEqual([]);
  });
});
