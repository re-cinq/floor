# Health

The floor says of itself whether it is up, what it runs and how much work it holds. This spec says what the health routes, the version route and the metrics route answer and who may call them, what a replica does with its database schema when it starts and what it refuses to start on, what a handful of the metrics count, and how old the numbers of a scrape can be. The [API sketch](../../docs/api_sketch.md) lists the routes, [decisions](../../docs/decisions.md) records why, and the website's pages [HTTP API](../../website/src/content/docs/reference/http-api.md) and [metrics](../../website/src/content/docs/reference/metrics.md) say the same for whoever runs a floor. Which replica runs the loop, and what the routes say about it, is in [sweep](../sweep/spec.md), the clusters that `GET /version` lists are in [presence](../presence/spec.md), and what every other route answers each kind of caller is in [security](../security/spec.md).

## The health routes

- `GET /healthz` answers while the process is up.
- `GET /readyz` answers 503 when the replica cannot reach its database within two seconds.
- `GET /readyz` asks the database on a connection of its own, so a replica whose requests hold every connection of the request pool still answers that it is ready.
- `GET /healthz`, `GET /readyz`, `GET /version` and `GET /metrics` need no token and answer a caller who presents no credential.

## The version

- `GET /version` answers the build of the instance that answers.
- `GET /version` answers the schema version, which is the number of the store's migrations.
- For a live cluster, `GET /version` answers the agent subsystem the cluster runs and the models the cluster can run, and it answers null for either one that the cluster agent cannot read.

## Starting

- Every replica of the API migrates the schema of its database when it starts.
- A migration holds a lock for its whole run, so of two replicas that start at once the second waits and then finds nothing left to do.
- A floor with a URL for its git credential provider and no token for that provider refuses to start.
- The floor does not start with a gateway signing key that is not Ed25519, or with a retired key that is not a public Ed25519 key or that carries its private member.
- A floor with no gateway signing key and no retired key starts, and `GET /.well-known/jwks.json` answers an empty key set.

## What the metrics count

- `GET /metrics` answers in the Prometheus text format.
- `floor_runs_open` counts the runs that have not settled.
- `floor_runs_settled_total` counts the settled runs, by their outcome.
- `floor_visits_open` counts the visits with no report yet.
- `floor_visits_total` counts the finished visits.
- `floor_events_queue_depth` counts the events not yet acked, dead or dropped, and `floor_events_dead_total` counts the dead events.
- A metric ending in `_total` counts the rows still stored, so it goes down when old runs are pruned.

## Reading the numbers

- Each replica reads the numbers from the database again no sooner than a minute after its last read ended, whether that read failed or not.
- A scrape of a replica that keeps numbers is answered at once with the last numbers read, and a read that is due starts in the background.
- A scrape of a replica that keeps no numbers waits for a read when one is due, and it gets the error when that read fails.
- A scrape of a replica that keeps no numbers gets 503 while the next read is not due yet.
- A read that fails once numbers are kept leaves them in place.
- `floor_metrics_age_seconds` says how many seconds old the numbers are at the scrape.
