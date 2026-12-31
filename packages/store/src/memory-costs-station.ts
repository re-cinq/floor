// The in-memory twin of costs-station-sql.ts: the station a visit of the cost rollups belongs to.

import type { DefinitionRow } from "./definitions.js";
import { compareText } from "./memory-collation.js";
import type { MemoryDefinitionState } from "./memory-definitions.js";
import type { StoredVisit } from "./memory-open-visit.js";
import { repoLineId } from "./repo-name.js";
import type { LineBody, LineNode, Run } from "./types.js";

export function stationIdOfVisit(state: MemoryDefinitionState): (visit: StoredVisit, run: Run) => string | null {
  const rows = [...state.histories.values()].flat();
  const lineNodes = lineNodesByVersion(rows);
  const lowestByHash = lowestStationByHash(rows);

  return (visit, run) => namedStation(nodesOfRun(lineNodes, run), visit.nodeId) ?? lowestByHash.get(visit.stationHash ?? "") ?? null;
}

function lineNodesByVersion(rows: DefinitionRow<unknown>[]): Map<string, LineNode[]> {
  const lines = rows.filter(({ kind }) => kind === "line" || kind === "repo_line");

  return new Map(lines.map(({ kind, id, hash, body }) => [`${kind}:${id}:${hash}`, (body as LineBody).nodes]));
}

function lowestStationByHash(rows: DefinitionRow<unknown>[]): Map<string, string> {
  // Highest id first, so the lowest is the one the map keeps.
  const stations = rows.filter(({ kind }) => kind === "station").sort((left, right) => compareText(right.id, left.id));

  return new Map(stations.map(({ hash, id }) => [hash, id]));
}

// The floor-wide version before the repository's own, as versionOfRun reads it.
function nodesOfRun(lineNodes: Map<string, LineNode[]>, { lineId, lineHash, repo }: Run): LineNode[] {
  const floorWide = lineNodes.get(`line:${lineId}:${lineHash}`);

  if (floorWide || repo === null) return floorWide ?? [];

  return lineNodes.get(`repo_line:${repoLineId(lineId, repo)}:${lineHash}`) ?? [];
}

/** Without the hash a line may pin its station to. */
function namedStation(nodes: LineNode[], nodeId: string): string | undefined {
  const station = nodes.find((node) => node.id === nodeId)?.station;

  return station?.split("@")[0];
}
