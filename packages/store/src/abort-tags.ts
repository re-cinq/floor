// Which workers may take the abort of a visit (docs/assembly_run_storage.md, "Dispatch").

/** A cluster that claimed the dispatch holds the pod, so only a claim offering that cluster's own tag takes the abort. Any other claimer leaves the dispatch's tags as they are. */
export function abortTags(dispatchTags: string[], claimedBy: string | null | undefined): string[] {
  return claimedBy?.startsWith("cluster:") ? [...new Set([...dispatchTags, claimedBy])] : dispatchTags;
}
