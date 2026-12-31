// The station a visit of the costs query belongs to: stations of the same content share a hash, so joining every definition would count a visit again.

/** The id the run's line version names for the node, without its pinned hash, the floor-wide version before the repository's own. */
const NAMED_BY_LINE = `select split_part(node->>'station', '@', 1)
  from definitions version, jsonb_array_elements(version.body->'nodes') node
  where version.hash = ar.line_hash
    and ((version.kind = 'line' and version.id = ar.line_id) or (version.kind = 'repo_line' and version.id = ar.line_id || '@' || ar.repo))
    and node->>'id' = sr.node_id
  order by version.kind
  limit 1`;

const LOWEST_OF_HASH = `select min(id collate "C") from definitions where kind = 'station' and hash = sr.station_hash`;

/** One row a visit, over `station_runs sr` joined to `assembly_runs ar`; the in-memory twin is stationIdOfVisit in memory-costs-station.ts. */
export const STATION_OF_VISIT = `left join lateral (select coalesce((${NAMED_BY_LINE}), (${LOWEST_OF_HASH})) as id) d on true`;
