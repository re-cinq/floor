// The parking series of GET /metrics over the runs in memory: what metrics-parks-sql.ts selects.

import { countSeries } from "./memory-run-metrics.js";
import type { DefinitionCatalog } from "./definitions.js";
import { versionOfRun } from "./line-of-run.js";
import type { StoredVisit } from "./memory-open-visit.js";
import { PARK_LABELS } from "./metrics-parks-sql.js";
import type { CountSeries } from "./metrics-sql.js";
import type { LineBody, LineEdge, Run, StationBody } from "./types.js";

/** One row per finished visit, not cancelled, whose outcome takes an edge marked park or into a human station. */
export async function parkSeries(definitions: DefinitionCatalog, runs: Run[], visits: StoredVisit[]): Promise<CountSeries[]> {
  const parked = await Promise.all(
    runs.map(async (run) => {
      const line = (await versionOfRun(definitions, run))?.body;
      const finished = visits.filter((visit) => visit.runId === run.id && visit.finishedAt !== null && isReason(visit.report?.outcome));

      if (!line) return [];

      const rows = await Promise.all(
        finished.map(async (visit) => ((await isPark(definitions, line, edgeTaken(line, visit))) ? [{ line_id: run.lineId, node_id: visit.nodeId, reason: visit.report!.outcome }] : [])),
      );

      return rows.flat();
    }),
  );

  return countSeries(parked.flat(), PARK_LABELS);
}

function isReason(outcome: string | undefined): outcome is string {
  return outcome !== undefined && outcome !== "cancelled";
}

/** The exact outcome's edge before an `always` one, as the walk picks it. */
function edgeTaken(line: LineBody, visit: StoredVisit): LineEdge | undefined {
  const leaving = line.edges.filter((edge) => edge.from === visit.nodeId);

  return leaving.find((edge) => edge.on === visit.report?.outcome) ?? leaving.find((edge) => edge.on === "always");
}

async function isPark(definitions: DefinitionCatalog, line: LineBody, edge: LineEdge | undefined): Promise<boolean> {
  if (!edge) return false;

  return edge.park === true || (await entersHumanStation(definitions, line, edge.to));
}

async function entersHumanStation(definitions: DefinitionCatalog, line: LineBody, nodeId: string): Promise<boolean> {
  const node = line.nodes.find(({ id }) => id === nodeId);
  const [stationId] = (node?.station ?? "").split("@");
  const station = stationId ? await definitions.latest<StationBody>("station", stationId) : null;

  return station?.body.kind === "human";
}
