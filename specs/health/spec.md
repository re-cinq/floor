# Health

The floor says of itself whether it is up, what it runs and how much work it holds. This spec says what the health routes, the version route and the metrics route answer and who may call them, what a replica does with its database schema when it starts and what it refuses to start on, what the metrics count and how old the numbers of a scrape can be. The [API sketch](../../docs/api_sketch.md) lists the routes, [decisions](../../docs/decisions.md) records why, and the website's pages [HTTP API](../../website/src/content/docs/reference/http-api.md) and [metrics](../../website/src/content/docs/reference/metrics.md) say the same for whoever runs a floor. Which replica runs the loop, and what the routes say about it, is in [sweep](../sweep/spec.md), the clusters that `GET /version` lists are in [presence](../presence/spec.md), how the floor remembers the pipeline files that ran is in [migrations](../migrations/spec.md), and what every other route answers each kind of caller is in [security](../security/spec.md).

## The health routes

- `GET /healthz` answers while the process is up.
- `GET /readyz` answers 503 when the replica cannot reach its database within two seconds.
- `GET /readyz` asks the database on a connection of its own, so a replica whose requests hold every connection of the request pool still answers that it is ready.
- A replica that serves keeps running when it loses its connections to the database, idle or in use, and asks the next query on a new one. ([validated by answers the next query on a new backend after idle backend termination](../../packages/store/src/pg-lost-connection.test.ts#L38), [validated by rejects the checked-out client's next query and answers 1 on the pool after backend termination](../../packages/store/src/pg-lost-connection.test.ts#L54))
- A connection that is lost while idle is logged with the reason the database gave. ([validated by logs one database connection line with the Postgres reason for an idle loss](../../packages/store/src/pg-lost-connection.test.ts#L46))
- `GET /healthz`, `GET /readyz`, `GET /version` and `GET /metrics` need no token and answer a caller who presents no credential.
- The cluster agent answers 200 with its uptime on every path of its health port for as long as its process runs, whatever the state of the floor or of Kubernetes.

## The version

- `GET /version` answers the build of the instance that answers.
- `GET /version` answers `dev` as the build of an instance that was given none.
- `GET /version` answers the schema version, which is the number of migration files the build ships and not what the database holds.
- For a live cluster, `GET /version` answers the agent subsystem the cluster runs and the models the cluster can run, and it answers null for either one that the cluster agent cannot read.
- `GET /version` asks the database for the live clusters, so it fails when the database cannot be reached, unlike `GET /healthz`.

## Starting

- Every replica of the API migrates the schema of its database when it starts.
- A migration holds a lock for its whole run, so of two replicas that start at once the second waits, for as long as the first takes, and then finds nothing left to do. ([validated by applies a migration once when two pools migrate at the same moment](../../packages/store/src/migrate.test.ts#L49), [validated by applies nothing after waiting for another migrate's lock longer than a statement_timeout of 100 ms](../../packages/store/src/migrate.test.ts#L83))
- A floor with a URL for its git credential provider and no token for that provider refuses to start.
- The floor does not start with a gateway signing key that is not Ed25519, or with a retired key that is not a public Ed25519 key or that carries its private member.
- A floor with no gateway signing key and no retired key starts, and `GET /.well-known/jwks.json` answers an empty key set.
- A replica migrates before it listens, and it exits when the database cannot be reached at its start.
- Migrations are applied in the order of their file names, each in one transaction and each once, so a migration that fails leaves nothing of itself, and the replica that ran it exits.
- A floor with no service token or no visit token secret refuses to start.
- A floor whose retired-keys setting is not a JSON array refuses to start.
- A number in the floor's settings that is not a number, such as `PORT` or `FLOOR_POLL_MS`, is replaced by its default, and the floor starts.
- A floor whose port is taken does not start.
- A floor that is told to stop ends its loop first, then stops answering requests, then closes its listening connection and its probe.
- The database stops any statement of the floor that runs longer than 30 seconds, except a migration, which has no time limit. ([validated by applies a migration that runs longer than the pool's statement_timeout](../../packages/store/src/migrate.test.ts#L61))

## What the metrics count

- `GET /metrics` answers in the Prometheus text format.
- `floor_runs_open` counts the runs that have not settled.
- `floor_runs_settled_total` counts the settled runs, by their outcome.
- `floor_visits_open` counts the visits with no report yet, also a visit that a settled run left without a report, until a start by hand closes it or the sweeper reports it.
- `floor_visits_total` counts the finished visits.
- `floor_events_queue_depth` counts the events not yet acked, dead or dropped, and `floor_events_dead_total` counts the dead events.
- A metric ending in `_total` counts the rows still stored, so it goes down when old runs are pruned.
- `GET /metrics` also gives, each as a gauge read from the stored rows, the runs started, the settled runs by line, the durations of runs and of visits, the visits started, the visits past their deadline, the revisits of a node, the loop-backs, the loop limit hits, the fallback restarts, the waits and the answers at human stations, the parks, the cost, the tokens, the visits with missing cost and the wait of an event to be claimed.
- The metrics of runs carry the label `pipeline_version`, which is the first 12 characters of the hash of the run's line version.
- The duration histograms have bounds that double, from one minute for a run, from ten seconds for a visit, from a tenth of a second for the wait of an event to be claimed and from one minute for a person's answer. ([validated by buckets run durations of 60s and 61s on and just past the 60s bound](../../packages/store/src/run-metrics.test.ts#L282), [validated by buckets visit durations of 10s and 11s on and just past the 10s bound](../../packages/store/src/run-metrics.test.ts#L292), [validated by buckets claim latencies of 0.1s and 0.101s on and just past the 0.1s bound](../../packages/store/src/run-metrics.test.ts#L302), [validated by lists doubling le bounds from 60 seconds and counts a 90 second and a 25 hour wait in their buckets](../../apps/api/src/routes/metrics-human-bounds.acceptance.test.ts#L58))
- The claim-latency histogram covers only the acked events that were claimed within the last hour.
- A visit that was closed as `cancelled` is left out of the loop-backs, the answers and the waits at human stations and the parks.
- A park is a finished visit whose outcome takes an edge marked `park: true` or an edge into a node of a human station, read from the line version the run started with.
- `floor_visits_missing_cost` counts, by line, the agent visits that reported, hold at least one `llm_call` record and state no cost, so it leaves out a visit with no `llm_call` record, which `GET /costs` counts.

## Reading the numbers

- Each replica reads the numbers from the database again no sooner than a minute after its last read ended, whether that read failed or not.
- A scrape of a replica that keeps numbers is answered at once with the last numbers read, and a read that is due starts in the background.
- A scrape of a replica that keeps no numbers waits for a read when one is due, and it gets the error when that read fails.
- A scrape of a replica that keeps no numbers gets 503 while the next read is not due yet.
- A read that fails once numbers are kept leaves them in place.
- `floor_metrics_age_seconds` says how many seconds old the numbers are at the scrape.
- Scrapes that arrive while a read is running share that one read and start none of their own.
- Every number of a scrape comes from the numbers the replica keeps, except `floor_metrics_age_seconds` and `floor_loop_holds_lease`, which are worked out at the scrape.
