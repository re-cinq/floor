// VisitHistory over the runs in memory: it answers what PgVisitHistory's SQL does, newest first meaning opened last.

import type { MemoryRunState } from "./memory-run-state.js";
import type { ConversationCandidate, VisitHistory } from "./visit-history.js";
import type { Visit } from "./types.js";

export class MemoryVisitHistory implements VisitHistory {
  constructor(private readonly state: MemoryRunState) {}

  async priorErrors(runId: string, nodeId: string): Promise<(string | null)[]> {
    return this.newestFirst((visit) => visit.runId === runId && visit.nodeId === nodeId && visit.report?.outcome === "failed").map((visit) => visit.report?.error ?? null);
  }

  async latestSession(runId: string, nodeId: string): Promise<string | null> {
    const latest = this.newestFirst((visit) => visit.runId === runId && visit.nodeId === nodeId && succeeded(visit) && Boolean(visit.report?.sessionRef)).at(0);

    return latest?.report?.sessionRef ?? null;
  }

  async conversationCandidates(repo: string | null, nodeId: string): Promise<ConversationCandidate[]> {
    const runIds = new Set(this.state.runs.filter(({ run }) => run.repo === repo).map(({ run }) => run.id));

    return this.newestFirst((visit) => runIds.has(visit.runId) && visit.nodeId === nodeId && succeeded(visit) && Boolean(visit.report?.sessionRef)).map((visit) => ({
      runId: visit.runId,
      sessionRef: visit.report!.sessionRef!,
    }));
  }

  async visitSavedAs(sessionRef: string): Promise<string | null> {
    return this.newestFirst((visit) => visit.report?.sessionRef === sessionRef).at(0)?.id ?? null;
  }

  private newestFirst(matches: (visit: Visit) => boolean): Visit[] {
    return this.state.visits.filter(matches).reverse();
  }
}

function succeeded(visit: Visit): boolean {
  return visit.report !== null && visit.report.outcome !== "failed";
}
