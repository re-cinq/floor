// Which runs are on their repository's own version of a line: derived from the run's repo and line hash, never stored.
import type { DefinitionCatalog } from "./definitions.js";
import { repoLineId } from "./repo-name.js";
import type { Run } from "./types.js";

/** Each run on a version of its repository's own gains `lineScope`, the canonical repository; the others come back as they were. */
export async function withLineScope(definitions: DefinitionCatalog, runs: Run[]): Promise<Run[]> {
  const scopedIds = new Set(runs.flatMap((run) => (run.repo === null ? [] : [repoLineId(run.lineId, run.repo)])));
  const hashesOf = new Map(await Promise.all([...scopedIds].map(async (id) => [id, new Set((await definitions.versions("repo_line", id)).map(({ hash }) => hash))] as const)));

  return runs.map((run) => (run.repo !== null && hashesOf.get(repoLineId(run.lineId, run.repo))?.has(run.lineHash) ? { ...run, lineScope: run.repo } : run));
}
