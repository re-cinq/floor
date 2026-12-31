// From each rule of batches.maude to the step of the replay that does it. Every replay starts on a floor of its own.
import type { FloorBackend } from "../blobs/floor.js";
import { BatchesReplay, type BatchName, type Visit } from "./batches-replay.js";

export function batchesTable(backend: FloorBackend) {
  let replay: BatchesReplay;

  const start = async (visit: [Visit, string][], recordsPostLeft: [Visit, BatchName][], costBatchLeft: Visit[]) => {
    replay = await BatchesReplay.open(backend, visit[0]!, { posts: recordsPostLeft, malformed: costBatchLeft });
  };

  const post = (call: Visit, batch: BatchName) => replay.post(call, batch);
  const postMalformed = (call: Visit) => replay.postMalformed(call);

  return {
    read: () => replay.facts(),
    table: {
      start,
      "records-worker-posts-batch": post,
      "cost-malformed-batch-arrives": postMalformed,
    },
  };
}
