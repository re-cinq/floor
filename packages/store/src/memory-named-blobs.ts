// Which blobs the runs, records and line definitions in memory name, as pure functions: what the `named` query in BlobsStore.reapUnreferenced decides in SQL.

import type { Blob } from "./blobs.js";
import { blobsNamedByLines, type MemoryDefinitionState } from "./memory-definitions.js";
import { blobsNamedByRecords, type MemoryRecordState } from "./memory-records.js";
import { blobsNamedByRuns, type MemoryRunState } from "./memory-run-state.js";

export interface MemoryNamingStates {
  runs: MemoryRunState;
  records: MemoryRecordState;
  definitions: MemoryDefinitionState;
}

export function namedBlobs({ runs, records, definitions }: MemoryNamingStates): Set<string> {
  return new Set([...blobsNamedByRuns(runs), ...blobsNamedByRecords(records), ...blobsNamedByLines(definitions)]);
}

/** A blob is reapable when it was stored before the cut-off and nothing names it. */
export function isReapableBlob(blob: Blob, storedBefore: Date, named: Set<string>): boolean {
  return blob.createdAt < storedBefore && !named.has(blob.hash);
}
