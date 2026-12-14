// The human gate series of GET /metrics: finished visits of stations whose kind is human, the ones a run cancelled left out.

/** The kind of each station body, taken once per hash: stations whose bodies are identical share a hash, so joining every definition would count a visit again. */
export const STATION_KIND_BY_HASH = `(select distinct on (hash) hash, body->>'kind' as kind from definitions where kind = 'station') d`;

const MINUTE_SECONDS = 60;
const TEN_MINUTES_SECONDS = 600;
const HOUR_SECONDS = 3600;
const WORKING_DAY_SECONDS = 28_800;
const DAY_SECONDS = 86_400;
const THREE_DAYS_SECONDS = 259_200;

export const HUMAN_WAIT_BOUNDS = [MINUTE_SECONDS, TEN_MINUTES_SECONDS, HOUR_SECONDS, WORKING_DAY_SECONDS, DAY_SECONDS, THREE_DAYS_SECONDS];
export const HUMAN_WAIT_LABELS = ["line_id", "node_id"];
export const HUMAN_VERDICT_LABELS = ["line_id", "node_id", "outcome"];

const ANSWERED_HUMAN_VISITS = `from station_runs sr
  join assembly_runs ar on ar.id = sr.assembly_run_id
  join ${STATION_KIND_BY_HASH} on d.hash = sr.station_hash
  where d.kind = 'human' and sr.finished_at is not null and sr.outcome is not null and sr.outcome <> 'cancelled'`;

/** Seconds from a human visit opening to its answer. */
export const HUMAN_WAITS = `select ar.line_id, sr.node_id, extract(epoch from sr.finished_at - sr.opened_at)::float8 as seconds ${ANSWERED_HUMAN_VISITS}`;

/** What people answered at each human gate, the outcome as reported. */
export const HUMAN_VERDICTS = `select ar.line_id, sr.node_id, sr.outcome, count(*)::text as count ${ANSWERED_HUMAN_VISITS}
  group by ar.line_id, sr.node_id, sr.outcome order by ar.line_id collate "C", sr.node_id collate "C", sr.outcome collate "C"`;
