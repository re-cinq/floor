// The `pipeline_version` label of GET /metrics: the first 12 hex characters of a run's line hash, the short form Studio shows for a station version.
const PIPELINE_VERSION_LENGTH = 12;

/** The SQL that selects the label from a run's `line_hash` column. */
export function pipelineVersionSql(lineHashColumn: string): string {
  return `left(${lineHashColumn}, ${PIPELINE_VERSION_LENGTH}) as pipeline_version`;
}

export function pipelineVersionOf(lineHash: string): string {
  return lineHash.slice(0, PIPELINE_VERSION_LENGTH);
}
