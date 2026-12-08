// Who answers each station of a test line: an agent and its vendor, a worker or a person.
import { vendorOf } from "@floor/agent-runner";
import type { StationBody } from "@re-cinq/floor-contracts";
import type { TestLine } from "./test-line.js";

interface AgentSetting {
  model?: string;
}

type AnsweredBy =
  | { kind: "agent"; vendor: string; model?: string }
  | { kind: "worker"; tag: string }
  | { kind: "person" };

export interface WhoAnswersRow {
  nodeId: string;
  stationId: string;
  answeredBy: AnsweredBy;
}

export function whoAnswersOf(line: TestLine, agentSettings: ReadonlyMap<string, AgentSetting>): WhoAnswersRow[] {
  const { nodes } = line.body;

  return nodes.flatMap((node) => {
    const stationId = node.station;
    const station = stationId === undefined ? undefined : line.stations.get(stationId);
    if (stationId === undefined || station === undefined) return [];

    return [{ nodeId: node.id, stationId, answeredBy: answeredByOf(stationId, station, agentSettings) }];
  });
}

function answeredByOf(stationId: string, station: StationBody, agentSettings: ReadonlyMap<string, AgentSetting>): AnsweredBy {
  if (station.kind === "service") return { kind: "worker", tag: `station:${stationId}` };
  if (station.kind === "human") return { kind: "person" };

  return agentAnswerOf(agentSettings.get(station.agentDefinition ?? "")?.model);
}

function agentAnswerOf(model: string | undefined): AnsweredBy {
  const vendor = vendorOf(model ?? "");

  return model === undefined ? { kind: "agent", vendor } : { kind: "agent", vendor, model };
}
