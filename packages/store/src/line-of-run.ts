// A run and the line body it started on: the one loader both stores' walks and node lookups share.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog } from "./definitions.js";
import type { LineBody, Run } from "./types.js";

export interface RunLookup {
  definitions: DefinitionCatalog;
  runById: (runId: string) => Promise<Run | null>;
}

export async function lineOfRun(lookup: RunLookup, runId: string): Promise<{ run: Run; line: LineBody }> {
  const run = await lookup.runById(runId);

  enforce(run, `no run "${runId}"`);
  const line = await lookup.definitions.byHash<LineBody>("line", run.lineId, run.lineHash);

  enforce(line, `line "${run.lineId}"@${run.lineHash} is gone`);

  return { run, line: line.body };
}
