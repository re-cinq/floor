// The sample line and the watcher line as the catalog holds them, and the run of one of them that is begun and whose agent visit reports with no cost.
import type { MemoryStores } from "../../packages/store/src/memory-stores.js";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";

export const AGENT_NODE = "first";

const SCHEDULE = "begun-by-hand";

const LINE: LineBody = {
  entry: AGENT_NODE,
  exit: "done",
  start: { on: ["internal.cost.missing"], args: { unpriced_visit: "{visitId}" } },
  args: { unpriced_visit: { kind: "value" } },
  nodes: [{ id: AGENT_NODE, station: AGENT_NODE }, { id: "second", station: "second" }, { id: "done" }],
  edges: [{ from: AGENT_NODE, to: "second", on: "success" }, { from: "second", to: "done", on: "success" }],
};

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success"], needs: [], produces: [] };

const SERVICE_STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [], produces: [] };

const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

/** The run has a schedule only because the store hands a run's schedule to the runs it starts, which is all it keeps of who started which. */
export async function beginByHand(stores: MemoryStores, lineIds: string[], lineId: string): Promise<string> {
  await putLines(stores, lineIds);
  const startItems = { unpriced_visit: { kind: "value" as const, ref: "none", by: "start" } };
  const { run } = await stores.runs().start({ lineId, repo: "github.com/re-cinq/floor", startItems, schedule: SCHEDULE });
  const { visit } = await stores.runs().openVisit(run.id, AGENT_NODE, 1);

  await stores.runs().report(visit.id, { outcome: "success" });

  return run.id;
}

async function putLines(stores: MemoryStores, lineIds: string[]): Promise<void> {
  const definitions = stores.definitions();

  await Promise.all([
    ...lineIds.map((lineId) => definitions.put("line", lineId, LINE)),
    definitions.put("station", AGENT_NODE, AGENT_STATION),
    definitions.put("station", "second", SERVICE_STATION),
    definitions.put("agent_definition", "drafter", AGENT),
  ]);
}
