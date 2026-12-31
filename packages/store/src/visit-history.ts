// What earlier visits tell a new one at open: failure messages and the conversation to resume; Postgres answers each with one query.

import type { Queryable } from "./rows.js";

export interface ConversationCandidate {
  runId: string;
  sessionRef: string;
}

export interface VisitHistory {
  /** The error message of each failed visit of the node in the run, newest first; null where a failure reported none. */
  priorErrors(runId: string, nodeId: string): Promise<(string | null)[]>;
  /** The session of the node's newest finished, non-failed visit in the run that kept one. */
  latestSession(runId: string, nodeId: string): Promise<string | null>;
  /** The finished, non-failed visits of the node that kept a session, across the runs of the repo (null matches runs without one), newest first. */
  conversationCandidates(repo: string | null, nodeId: string): Promise<ConversationCandidate[]>;
  /** The newest visit whose report carries this conversation archive. */
  visitSavedAs(sessionRef: string): Promise<string | null>;
}

export class PgVisitHistory implements VisitHistory {
  constructor(private readonly connection: Queryable) {}

  async priorErrors(runId: string, nodeId: string): Promise<(string | null)[]> {
    const { rows } = await this.connection.query(
      `select report->>'error' as error from station_runs
     where assembly_run_id = $1 and node_id = $2 and outcome = 'failed'
     order by id desc`,
      [runId, nodeId],
    );

    return rows.map((row: { error: string | null }) => row.error);
  }

  async latestSession(runId: string, nodeId: string): Promise<string | null> {
    const { rows } = await this.connection.query(
      `select session_ref from station_runs
     where assembly_run_id = $1 and node_id = $2 and outcome is not null and outcome <> 'failed'
       and session_ref is not null
     order by id desc limit 1`,
      [runId, nodeId],
    );

    return rows[0]?.session_ref ?? null;
  }

  async conversationCandidates(repo: string | null, nodeId: string): Promise<ConversationCandidate[]> {
    const { rows } = await this.connection.query(
      `select s.assembly_run_id as run_id, s.session_ref
     from station_runs s join assembly_runs r on r.id = s.assembly_run_id
     where r.repo is not distinct from $1 and s.node_id = $2 and s.outcome is not null and s.outcome <> 'failed'
       and s.session_ref is not null
     order by s.id desc`,
      [repo, nodeId],
    );

    return rows.map(toConversationCandidate);
  }

  async visitSavedAs(sessionRef: string): Promise<string | null> {
    const { rows } = await this.connection.query(`select station_run_id from station_runs where session_ref = $1 order by id desc limit 1`, [sessionRef]);

    return rows[0]?.station_run_id ?? null;
  }
}

// snake_case mirrors Postgres's own column name verbatim, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
function toConversationCandidate(row: { run_id: string; session_ref: string }): ConversationCandidate {
  return { runId: row.run_id, sessionRef: row.session_ref };
}
/* eslint-enable @typescript-eslint/naming-convention */
