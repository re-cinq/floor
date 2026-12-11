// A visit of an agent station that is dispatched, then told what its agent did through the sink, for the suites of what the sink makes of those events.
import type { LineBody, StationBody } from "@floor/store";
import { authHeaders, injectJson, type TestServer } from "../test-server.js";

export const JUDGE_LINE: LineBody = {
  entry: "judge",
  exit: "done",
  args: {},
  nodes: [{ id: "judge", station: "judge" }, { id: "done" }],
  edges: [
    { from: "judge", to: "done", on: "success" },
    { from: "judge", to: "done", on: "changes_requested" },
  ],
};

/** The `judge` station, run by the agent definition of that name and producing what the suite names. */
export function judgeStation(agentDefinition: string, produces: StationBody["produces"] = []): StationBody {
  return { kind: "agent", agentDefinition, outcomes: ["success", "changes_requested"], needs: [], produces };
}

export interface SinkedVisit {
  line: { id: string; body: LineBody };
  station: StationBody;
  agentName: string;
  agent: object;
  events: object[];
}

/** Puts the definitions, starts a run, passes the loop to dispatch its visit, posts each event to the visit's sink, and passes the loop again. */
export async function visitAfterSink(floor: TestServer, { line, station, agentName, agent, events }: SinkedVisit) {
  const { definitions, runs } = floor.deps();

  await Promise.all([definitions.put("line", line.id, line.body), definitions.put("station", line.id, station), definitions.put("agent_definition", agentName, agent)]);
  const { run } = await runs.start({ lineId: line.id, repo: "r", startItems: {} });

  await floor.loop().pass();
  const [visit] = await runs.visits(run.id);

  for (const event of events) await injectJson(floor.server(), { method: "POST", url: `/station-runs/${visit!.id}/sink`, headers: authHeaders(), payload: { source: { agent: "a" }, event } });
  await floor.loop().pass();

  return { runId: run.id, visitId: visit!.id, visit: await runs.visit(visit!.id) };
}
