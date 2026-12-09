// Who answers each station of a test line: an agent and its vendor, a worker or a person.
import { vendorOf } from "@floor/agent-runner";
import type { StationBody } from "@re-cinq/floor-contracts";
import type { TestLine } from "./test-line.js";

interface AgentSetting {
  model?: string;
}

type AnsweredBy =
  | { kind: "agent"; vendor: string; model?: string; launcher: string }
  | { kind: "worker"; tag: string }
  | { kind: "person" };

export interface WhoAnswersRow {
  nodeId: string;
  stationId: string;
  answeredBy: AnsweredBy;
}

type LauncherNameFor = (model: string | undefined) => string;

export function whoAnswersOf(line: TestLine, agentSettings: ReadonlyMap<string, AgentSetting>, launcherNameFor: LauncherNameFor): WhoAnswersRow[] {
  const { nodes } = line.body;

  return nodes.flatMap((node) => {
    const stationId = node.station;
    const station = stationId === undefined ? undefined : line.stations.get(stationId);
    if (stationId === undefined || station === undefined) return [];

    return [{ nodeId: node.id, stationId, answeredBy: answeredByOf(stationId, station, agentSettings, launcherNameFor) }];
  });
}

function answeredByOf(stationId: string, station: StationBody, agentSettings: ReadonlyMap<string, AgentSetting>, launcherNameFor: LauncherNameFor): AnsweredBy {
  if (station.kind === "service") return { kind: "worker", tag: `station:${stationId}` };
  if (station.kind === "human") return { kind: "person" };

  return agentAnswerOf(agentSettings.get(station.agentDefinition ?? "")?.model, launcherNameFor);
}

function agentAnswerOf(model: string | undefined, launcherNameFor: LauncherNameFor): AnsweredBy {
  return { kind: "agent", vendor: vendorOf(model ?? ""), ...(model === undefined ? {} : { model }), launcher: launcherNameFor(model) };
}
