import { expect, it } from "vitest";
import { describeOnEachStore, FIXED_NOW } from "./store-harness.fixtures.js";
import type { LineBody, StationBody } from "./types.js";

const MS_PER_SECOND = 1000;
const TIMEOUT_MINUTES = 20;
const TWENTY_MINUTES = 1200;
const TWENTY_FIVE_HOURS = 90_000;
const BOUNDS = [60, 600, 3600, 28_800, 86_400, 259_200];
const CUMULATIVE = [0, 0, 1, 1, 1, 2];

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "worker-agent", outcomes: ["success"], needs: [], produces: [] };
const HUMAN_STATION: StationBody = { kind: "human", outcomes: ["approved"], needs: [], produces: [] };
const STATIONS: Record<string, string> = { work: "worker", approve: "approver" };
const REVIEW_LOOP: LineBody = {
  entry: "work",
  exit: "done",
  args: {},
  nodes: [...Object.entries(STATIONS).map(([id, station]) => ({ id, station })), { id: "done" }],
  edges: [
    { from: "work", to: "approve", on: "success" },
    { from: "approve", to: "done", on: "approved" },
  ],
};

function after(seconds: number): Date {
  return new Date(FIXED_NOW.getTime() + seconds * MS_PER_SECOND);
}

describeOnEachStore("RunStore.metrics human waits", (harness) => {
  async function seed(): Promise<void> {
    await harness.definitions().put("station", "worker", AGENT_STATION);
    await harness.definitions().put("station", "approver", HUMAN_STATION);
    await harness.definitions().put("agent_definition", "worker-agent", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: TIMEOUT_MINUTES } });
    await harness.definitions().put("line", "review-loop", REVIEW_LOOP);
  }

  async function visitAnswered(nodeId: string, outcome: string, seconds: number): Promise<void> {
    const { run } = await harness.runs().start({ lineId: "review-loop", repo: null, startItems: {} });
    const { visit } = await harness.runs(() => FIXED_NOW).openVisit(run.id, nodeId, 1);

    await harness.runs(() => after(seconds)).report(visit.id, { outcome });
  }

  it("measures finished human visits that were not cancelled, and nothing else", async () => {
    await seed();
    await visitAnswered("approve", "approved", TWENTY_MINUTES);
    await visitAnswered("approve", "approved", TWENTY_FIVE_HOURS);
    await visitAnswered("approve", "cancelled", TWENTY_MINUTES);
    await visitAnswered("work", "success", TWENTY_MINUTES);
    const { run } = await harness.runs().start({ lineId: "review-loop", repo: null, startItems: {} });

    await harness.runs().openVisit(run.id, "approve", 1);

    expect((await harness.runs().metrics(FIXED_NOW)).humanWaits).toEqual([
      {
        labels: { line_id: "review-loop", node_id: "approve" },
        buckets: BOUNDS.map((upTo, index) => ({ upTo, count: CUMULATIVE[index] })),
        sum: TWENTY_MINUTES + TWENTY_FIVE_HOURS,
        count: 2,
      },
    ]);
  });
}, { needs: ["runs", "definitions"] });
