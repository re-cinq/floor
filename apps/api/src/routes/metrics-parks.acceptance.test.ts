import { describe, expect, it } from "vitest";
import type { AgentDefinitionBody, LineBody, LineEdge, StationBody } from "@floor/store";
import { openMemoryFloor, openPostgresFloor, seriesBlock, type FloorHarness } from "./metrics-floor.fixtures.js";

const HTTP_OK = 200;
const TIMEOUT_MINUTES = 10;

const AGENT_BODY: AgentDefinitionBody = {
  settings: { prompt: "Work.", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES },
};

const CHECKER_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "checker-agent",
  outcomes: ["story_unclear", "needs_approval", "ready"],
  needs: [],
  produces: [],
};

const HUMAN_STATION: StationBody = {
  kind: "human",
  outcomes: ["approved"],
  needs: [],
  produces: [],
};

const WORKER_STATION: StationBody = {
  kind: "agent",
  agentDefinition: "worker-agent",
  outcomes: ["success"],
  needs: [],
  produces: [],
};

const PARK_EDGE = { from: "check", to: "done", on: "story_unclear", park: true } as LineEdge;

const TRIAGE_LINE: LineBody = {
  entry: "check",
  exit: "done",
  args: {},
  nodes: [
    { id: "check", station: "checker" },
    { id: "approve", station: "reviewer" },
    { id: "work", station: "worker" },
    { id: "done" },
  ],
  edges: [
    PARK_EDGE,
    { from: "check", to: "approve", on: "needs_approval" },
    { from: "check", to: "work", on: "ready" },
    { from: "approve", to: "done", on: "approved" },
    { from: "work", to: "done", on: "success" },
  ],
};

async function seedParkingRuns({ deps, advance }: FloorHarness): Promise<void> {
  await deps.definitions.put("agent_definition", "checker-agent", AGENT_BODY);
  await deps.definitions.put("agent_definition", "worker-agent", AGENT_BODY);
  await deps.definitions.put("station", "checker", CHECKER_STATION);
  await deps.definitions.put("station", "reviewer", HUMAN_STATION);
  await deps.definitions.put("station", "worker", WORKER_STATION);
  await deps.definitions.put("line", "triage", TRIAGE_LINE);

  async function reportCheck(outcome: string): Promise<string> {
    const { run } = await deps.runs.start({ lineId: "triage", repo: null, startItems: {} });

    advance();
    const { visit } = await deps.runs.openVisit(run.id, "check", 1);

    advance();
    await deps.runs.report(visit.id, { outcome });

    return run.id;
  }

  await reportCheck("story_unclear");
  await reportCheck("story_unclear");
  await reportCheck("needs_approval");

  const readyRunId = await reportCheck("ready");

  advance();
  const { visit: workVisit } = await deps.runs.openVisit(readyRunId, "work", 1);

  advance();
  await deps.runs.report(workVisit.id, { outcome: "success" });

  const { run: cancelledRun } = await deps.runs.start({ lineId: "triage", repo: null, startItems: {} });

  advance();
  await deps.runs.openVisit(cancelledRun.id, "check", 1);
  advance();
  await deps.runs.cancel(cancelledRun.id, "cancelled by caller");
}

describe("GET /metrics parking counts", () => {
  it.each([
    { store: "memory", open: openMemoryFloor },
    { store: "postgres", open: openPostgresFloor },
  ])("exposes floor_parks_total{line_id,node_id,reason} as a gauge in Prometheus text on $store", async ({ open }) => {
    const harness = await open();

    try {
      await seedParkingRuns(harness);
      const response = await harness.server.inject({ method: "GET", url: "/metrics" });

      expect({
        statusCode: response.statusCode,
        parks: seriesBlock(response.payload, "floor_parks_total"),
      }).toEqual({
        statusCode: HTTP_OK,
        parks: {
          typeLine: "# TYPE floor_parks_total gauge",
          sampleLines: [
            'floor_parks_total{line_id="triage",node_id="check",reason="needs_approval"} 1',
            'floor_parks_total{line_id="triage",node_id="check",reason="story_unclear"} 2',
          ],
        },
      });
    } finally {
      await harness.close();
    }
  });
});
