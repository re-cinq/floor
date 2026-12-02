import type { LineBody, Report, StationBody } from "@re-cinq/floor-contracts";
import { Refusal } from "./refusal.js";

interface ReportCheck {
  line: LineBody;
  nodeId: string;
  stationOf: (stationId: string) => StationBody | undefined;
  report: Report;
}

export function checkReport(check: ReportCheck): void {
  const reason = reportRefusalOf(check);

  if (reason) throw new Refusal(reason);
}

/** The reason a report is wrong whatever the run holds, or undefined when it is not. */
export function reportRefusalOf({ line, nodeId, stationOf, report }: ReportCheck): string | undefined {
  const node = line.nodes.find((candidate) => candidate.id === nodeId);

  if (!node) return `node ${nodeId} is not in the line`;
  const station = node.station ? stationOf(node.station) : undefined;

  if (!node.station || !station) return `node ${nodeId} names no station, so it takes no report`;

  return outcomeRefusalOf(node.id, node.station, station, report) ?? producedRefusalOf(node.station, station, report);
}

function outcomeRefusalOf(nodeId: string, stationId: string, { outcomes }: StationBody, { outcome }: Report): string | undefined {
  return outcomes.includes(outcome) ? undefined : `${nodeId} cannot report ${outcome}: its station ${stationId} has the outcomes ${outcomes.join(", ")}`;
}

function producedRefusalOf(stationId: string, { produces }: StationBody, { produced }: Report): string | undefined {
  const undeclared = Object.keys(produced ?? {}).find((name) => !produces.some((output) => output.name === name));

  return undeclared === undefined ? undefined : `${undeclared} is not an output of station ${stationId}`;
}
