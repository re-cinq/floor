// A run and the line body it started on: the one loader both stores' walks and node lookups share.

import { enforce } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog, DefinitionRow } from "./definitions.js";
import { repoLineId } from "./repo-name.js";
import type { LineBody, Run } from "./types.js";

export interface RunLookup {
  definitions: DefinitionCatalog;
  runById: (runId: string) => Promise<Run | null>;
}

/** The version a run started on, whether it is the floor-wide one or its repository's own. A version row never changes and archiving leaves it readable, so an open run keeps its line. */
export async function versionOfRun(definitions: DefinitionCatalog, run: Run): Promise<DefinitionRow<LineBody> | null> {
  const floorWide = await definitions.byHash<LineBody>("line", run.lineId, run.lineHash);

  if (floorWide || run.repo === null) return floorWide;

  return definitions.byHash<LineBody>("repo_line", repoLineId(run.lineId, run.repo), run.lineHash);
}

export async function lineOfRun(lookup: RunLookup, runId: string): Promise<{ run: Run; line: LineBody }> {
  const run = await lookup.runById(runId);

  enforce(run, `no run "${runId}"`);
  const line = await versionOfRun(lookup.definitions, run);

  enforce(line, `line "${run.lineId}"@${run.lineHash} is gone`);

  return { run, line: line.body };
}
