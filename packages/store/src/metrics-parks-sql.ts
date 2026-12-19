// The parking series of GET /metrics: finished visits, the ones a run cancelled left out, whose outcome takes an edge marked `park: true` or into a station of kind human. The edge is the one the run's line version (its line_hash) picks for the outcome: the exact outcome before `always`.

export const PARK_LABELS = ["line_id", "node_id", "reason"];

/** The latest kind of each station id: the kind of the station a node names (a `name@hash` pin counts as its name). */
const STATION_KIND_BY_ID = `(select distinct on (id) id, body->>'kind' as station_kind from definitions where kind = 'station' and archived_at is null order by id, created_at desc) s`;

export const PARKS = `select line_id, node_id, reason, count(*)::text as count from (
    select ar.line_id, sr.node_id, sr.outcome as reason, taken.edge, line.body as line_body
    from station_runs sr
    join assembly_runs ar on ar.id = sr.assembly_run_id
    cross join lateral (select l.body from definitions l where l.hash = ar.line_hash and l.kind in ('line', 'repo_line') limit 1) line
    cross join lateral (
      select e as edge from jsonb_array_elements(line.body->'edges') e
      where e->>'from' = sr.node_id and (e->>'on' = sr.outcome or e->>'on' = 'always')
      order by (e->>'on' = sr.outcome) desc limit 1
    ) taken
    where sr.finished_at is not null and sr.outcome is not null and sr.outcome <> 'cancelled'
  ) taking
  where coalesce((edge->>'park')::boolean, false) or exists (
    select 1 from jsonb_array_elements(line_body->'nodes') n
    join ${STATION_KIND_BY_ID} on s.id = split_part(n->>'station', '@', 1)
    where n->>'id' = edge->>'to' and s.station_kind = 'human'
  )
  group by line_id, node_id, reason order by line_id collate "C", node_id collate "C", reason collate "C"`;
