# @floor/store

The events queue, the definitions store and the `AssemblyRunStore`: the whole storage layer the plan describes (see [docs/assembly_run_storage.md](../../docs/assembly_run_storage.md)). This package is new. lore has no counterpart to port from. Its event bus is a separate service (`event-router`) with a subscriber/delivery model, which this plan replaces with one table and a tag filter.

## Where this fits

This is the only package that speaks to Postgres, and [`apps/api`](../../apps/api/README.md) is its only caller. No worker links it, so the queue is the only way into a floor's state. It calls [`@re-cinq/floor-assembly-lines`](../assembly-lines/README.md) for the walk decision and owns everything around it: the tables, the definitions, the queue, and the transaction that makes a report and what follows from it one write.

See [the map](../../README.md) for what sits either side of it.

## What is here

### Migrations and the connection

- `migrations/0001_init.sql` creates `definitions`, `assembly_runs`, `station_runs`, `events`, `blobs` and `station_run_records`, exactly as the storage doc's "Tables" section specifies. `station_runs.outcome` and `session_ref` are generated columns read out of the report's own JSON, so they can never disagree with it.
- `migrations/0002_run_feed.sql` creates `run_feed`, the run journal: everything that happens in a run, numbered 1, 2, 3 per run with no gap. Four triggers write it, on a record appended, a visit opened, a visit reported and a run settled, so no code that writes can forget to. Each entry is numbered under `pg_advisory_xact_lock(7233, hashtext(run))` and announced with `pg_notify('floor_run_feed', {schema, run})`.
- `migrations/0003_run_without_repo.sql` lets a run belong to no repository. Such a run stores a null repo, and two repo-less starts on one subject still join.
- `migrations/0004_floor_feed.sql` adds the floor-wide feed. A trigger on a new run tells a listener of the whole floor that a run started, and the notice names its kind.
- `migrations/0005_run_reopened.sql` journals a start by hand that reopens a settled run as `run_reopened`.
- `migrations/0006_fanout.sql` adds `station_runs.branch`, so a visit is told apart by node, iteration and branch.
- `migrations/0007_clusters.sql` creates `clusters` and `cluster_agent_definitions`: the clusters a floor drives and what each holds of every agent definition.
- `migrations/0008_cluster_versions.sql` adds `build` and `subsystem` to `clusters`, what each cluster-agent reports on every register.
- `migrations/0011_worker_claims.sql` creates `worker_claims`: the last claim each tag saw, who made it and when.
- `migrations/0012_visit_journal_entries.sql` journals a worker's claim of a run's `station_run.dispatch` as `visit_claimed`, and its dead-lettering as `visit_gave_up`. A dispatch of a run that does not exist is left out.
- `migrations/0013_cluster_token_hash.sql` adds `token_hash` to `clusters`: the SHA-256 of the token a cluster agent authenticates with as its own cluster, set by `ClusterRegistry.create`.
- `migrations/0020_events_renewed_at.sql` adds `renewed_at` to `events`: when a claim on the event was last renewed.
- `migrations/0023_run_feed_settling.sql` adds `settling` to `run_feed`: how the run settled at a `run_settled` entry.
- `migrations/0024_clusters_registrable_tags.sql` adds `registrable_tags` to `clusters`: the tags its token may register, set at create and widened only by a registration with the service token.
- `pg.ts` has one pool per process and a plain migration runner, a `schema_migrations` table tracking applied filenames with no framework. `migrate` holds a Postgres advisory lock for its whole run (`withAdvisoryLock` in `lease.ts`), on one connection. Every API replica migrates at start and so does the chart's hook Job. The second waits for the first and then finds nothing left to do. Without the lock two of them collide inside Postgres on `create table if not exists`, which `migrate.test.ts` shows.
- `lease.ts` has `acquireLease`/`Lease`, a Postgres advisory lock (`pg_try_advisory_lock`) held on a dedicated client for the lease's lifetime. The lock is session-scoped, and a pooled `pool.query` would drop it on the next checkout. `isHeld()` says whether that connection is still there. Once it is not, the client is destroyed and not handed back to the pool. `memory-lease.ts` has the in-memory lease, one per `createMemoryStores()`: a second `acquireLease` answers null while one is held, and a release frees it once.
- `database-probe.ts` has `ReadinessProbe`, the port `/readyz` asks, and `DatabaseProbe`, which asks Postgres on a connection of its own. The in-memory stores answer with `memoryProbe` (`memory-lease.ts`), always reachable.

### The run journal

- `run-journal.ts` has `RunJournal.since(runId, after, limit)`: the journal's entries after a cursor, each with its visit and, for a record, the record, joined in at read time. A `visit_opened` entry tells the visit as it was opened, with no report. It answers null for a run that does not exist. It reads runs and visits through `RunStore` and the journal's rows through `JournalFeed` (`journal-feed.ts`): `PgJournalFeed` reads `run_feed`, and `MemoryJournalFeed` (`memory-journal-feed.ts`) reads a per-run journal the in-memory stores append to at the moments the seven triggers fire, so its numbering is the same.
- `run-notifier.ts` has `PgRunNotifier`, which tells listeners when a run's journal grows. It keeps one listening connection per process, outside the pool, named `floor-run-listener` and opened by the first `subscribe`. A notice from another schema is dropped. When the connection is lost it listens again with backoff and calls every listener's `resync`. `close()` ends it. `memory-run-notifier.ts` has `MemoryRunNotifier`, the same `RunNotifier` in memory: told at each in-memory journal append and at a run's start, it reads its listeners when the notice is delivered, a microtask later, as Postgres does when a notice arrives.

### Events

- `events.ts` has `EventStore`:
  - `enqueue` is idempotent on `dedupeKey`. It takes any key: `POST /events` refuses the floor's own (`keyRefusalOf` in `@re-cinq/floor-assembly-lines`).
  - `claim` takes a batch under `FOR UPDATE SKIP LOCKED`, filtered by name and, for `station_run.dispatch`/`abort`, by tag subset.
  - `claimExcept` has the same batch semantics but takes every name other than the excluded ones, with no tag filter. It is the floor's own loop's claim.
  - `renew` restarts the five minutes a claim has, for the worker that holds it.
  - `ack`, and `fail`/`deadLetter` (exponential backoff, or immediate dead-letter). They change nothing on an event already acked, dead or dropped, nor, given a worker, unless it holds the claim.
  - `dropQueued` is for `cancel`.
  - `listByRun`, and `feed`, the polled feed, which pages forward by id and filters by any of `after`/`name`/`runId`/`visitId`.
  - `unclaimedDispatches` is every `station_run.dispatch` no worker has ever claimed, 30 minutes after one first could (a hold by `not_before` does not count), a sweep's cue that no worker offers its tags.
- `memory-events.ts` has `MemoryEventStore`, the same `EventQueue` held in memory (state from `createMemoryEventState()`); it runs the same shared suites as `EventStore`, and its `reapSettledRunEvents` asks the in-memory run state when each run settled.
- `events-retention.ts` holds the query behind `EventStore.reapSettledRunEvents`, which deletes the events of runs settled before a cutoff (30 days, `EVENT_RETENTION_MS`), never an `internal.*` event nor one of no run.
- `event-match.ts` and `outside-events.ts` handle events from outside the walk. Whether an event starts a line (`startsOn`) and which waiting node it answers (`answersOf`) are rules of `@re-cinq/floor-assembly-lines`; `event-match.ts` keeps the start items rendered from a payload and the run's repo. `OutsideEvents.startLines` starts every assembly line whose latest version declares the event under `start.on` (`when` is equality, `args` are templates over the payload). `answer` writes the outcome a waiting node's `reports` declares for it. `runFor` finds the run by id, or by subject and repo, a subject alone naming a run with no repo. An event whose payload names no repo starts a run with none, on an assembly line that has no `git` argument. An assembly line never starts on an internal event of its own runs. `OutsideEvents` reads and writes through `RunStore`, `DefinitionCatalog` and `EventQueue` only (`openRunBySubject`, `visits`, `noteAnswered`), so the same class serves both stores.

### Definitions and lines

- `definitions.ts` has `DefinitionsStore`: `put` (idempotent by content hash), `latest`, `byHash`, `byHashOnly` (hash alone with no id, since a visit only ever records a station's hash), `versions` and `archive`. `DefinitionCatalog` is its port. `memory-definitions.ts` has `MemoryDefinitionCatalog`, the same port in memory: each id keeps its versions in the order they became the latest, bodies are kept in JSON form as jsonb does (`json-form.ts`, shared with the in-memory record trail): no undefined, Dates as strings, and keys in jsonb's order, shorter in UTF-8 bytes first, then by bytes, at every depth, except that integer-like keys come first in numeric order, where a JS object, and node-pg's `JSON.parse` of a Postgres row, put them. Every memory store keeps what Postgres keeps as jsonb through it: event payloads (the answered stamp included), a visit's brief and report, start items, record bodies, and a cluster's holdings, subsystem and model catalog. The catalog hands out copies.
- `run-args.ts` has `valueArgsOf`: a run's `value` start items by name, which `internal.run.started` and `internal.run.settled` carry as `args`. Files and repositories are left out.
- `gitArgNames`, in `@re-cinq/floor-assembly-lines`' `line-args.ts`, says which of an assembly line's arguments are of kind `git`. It is the one place that is asked. A start with no repo is refused when there is one, and a station's `git` need is checked against them.
- `validateLine`, in `@re-cinq/floor-assembly-lines`' `line-validation.ts` and re-exported here, reports every semantic problem in a line body, not only the first:
  - entry, exit and edge endpoints name real nodes
  - node ids are unique
  - `fail`, when given, names a node that is neither the entry nor the exit
  - every node but the exit and the fail node has an outgoing edge, and neither of those two has one
  - `start.args` names a declared argument
  - at most one argument is `subject`
  - every node's station (its `@hash` pin stripped) is a known one
- `start-events.ts` and `refusal.ts`, also in `@re-cinq/floor-assembly-lines`, give a node's start event name (its line's own `start:`, or `node.<id>.start`) and `Refusal`, the error for a request the store will never accept, as opposed to one worth retrying.
- `template.ts` is the one template engine: `{name}` over own, scalar fields only, single-pass, refused past 4 KB. Its tests are named after the attack each one stops.

### The run store

- `run-store.ts` has `RunStore`, the port of the run store; `AssemblyRunStore` implements it, and `runs` in `DispatchBriefsDeps`, `OutsideEventsDeps` and the API's `Deps` (`apps/api/src/deps.ts`) is typed by it. `dispatch-brief.ts` has `BriefSource`, the port `DispatchBriefs` implements; `DispatchBriefs` reads past visits through `VisitHistory` (`visit-history.ts`, `memory-visit-history.ts`), so the same class serves both stores.
- `assembly-run-store.ts` has `AssemblyRunStore`: `start`, `get`, `list`, `cancel`, `fail`, `bag` (and `bagOf`, for a caller that already holds the run), `next`, `settle`, `openVisit`, `openVisitByHand`, `nodeStartedBy`, `report`, `visits`, `visit`, `hasOpenRun` and `overdueVisits`. `hasOpenRun` says whether any run of a line is still open, which is what refuses archiving that line. A report's side effects (letting the claiming worker go, the missing-cost note, the out-of-credit pause) are in `report-effects.ts`. `overdueVisits` is every open visit whose deadline has passed. A human visit's deadline is null, so it never matches. What a start, a list and a page take and answer is in `run-shapes.ts`, so the SQL beside the store does not import the store.
  - Every follow-up event is written in the same transaction as the row that caused it (docs/assembly_run_storage.md, "Every follow-up event is written in the transaction that caused it").
  - A report on a visit whose dispatch a worker claimed also posts `station_run.abort`, so the worker lets go of whatever it holds for the visit. Cancel and fail post it for every open visit.
  - `openVisitByHand` on a finished run reopens it (`reopenRun`, then `closeOpenVisits` on everything its settling left open) and posts `internal.run.reopened`. Another open run on its subject refuses it.
- A repository's own version of a line is a `repo_line` definition under `repoLineId(lineId, repo)` (`repo-name.ts`): the line id, an `@` and the repository's canonical name. `lineToStart` (`start-line.ts`) takes the repository's latest version when the start names no `lineHash` and the repository has one that is not archived, and the floor-wide one otherwise; a `lineHash` is looked up in both kinds, and an archived version of either is refused. `versionOfRun` (`line-of-run.ts`) loads the version a run started on from either kind, so an archived version stays readable by its open runs. `withLineScope` (`line-scope.ts`) gives a run `lineScope`, the repository, when its `line_hash` is a version of its repository's own; nothing stores it. `RunStore.hasOpenRunOfRepoLine` is the question behind archiving a repository's version. `linesStartedBy` reads floor-wide lines only.
- `memory-run-store.ts` has `MemoryRunStore`, the same `RunStore` in memory (state from `createMemoryRunState()` in `memory-run-state.ts`, plain data so it can be written to disk). What both stores decide is shared: the walk after a report and the stop of a cancel or fail (`run-advance.ts`), loading a run's line (`line-of-run.ts`), the bag readers (`bag.ts`), the reopen event (`run-args.ts`). What Postgres answers with one multi-row query, memory answers with a pure predicate beside it: `memory-run-list.ts` (list filter, order, cursor), `memory-open-visit.ts` (visit filters, current node, overdue, which visits a start by hand closes), `memory-reopen.ts`. Where Postgres locks a row or relies on a unique index, memory serialises through `MemoryRunLock` (`memory-run-lock.ts`), per run for a report, a stop or a start by hand, and per subject for a start. Its `metrics` folds the same quantities as `metrics-sql.ts` in pure modules (`memory-run-metrics.ts`, `memory-run-histograms.ts`, `memory-run-costs.ts`), through the same `foldHistogramRows`. An agent visit whose model and fallback no live cluster can run opens and fails at once on both stores (`unrunnableModelRefusal` in `clusters.ts`).
- `resolve.ts`, `bag.ts` and `walk-graph.ts` fetch what a rule needs and hand it to `@re-cinq/floor-assembly-lines`, which holds the rule. `resolveNeeds` takes the bag item of each need from `needItemsOf` and flattens it for a brief (a file is `/blobs/<hash>`). `bagReaders` gives both run stores their `bag` and `bagOf`: it fetches the `produces` of each station a visit ran and calls `bagOf`. `buildWalkGraph` fetches the kind of each station a line names and calls `walkGraphOf`. `foldLineFiles` stays here: it turns a line's own `files` into `file` items `by: "line"`, seeded into `start` before the caller's own start items, which win on a name clash.
- `rows.ts`, `sql.ts` and `open-visit.ts` are the row mapping, the mutation and query SQL, and resolution-at-open behind the store. The SQL includes `blobHashesExist`, checked against a line's `files` before a run starts on them. Resolution-at-open covers the station, the agent definition and repo variant, needs, conversation continuation, failure context, deadline and dispatch tags.
- Each decision about a single row is a pure function, so the store around it only loads and saves, and a second store implementation can call the same rule:
  - `event-retry.ts`, `nextAttempt`: a failed event either waits out its backoff or, on its last allowed attempt, is dead-lettered. `EventStore.fail` reads the attempt count, calls it and updates, with no row lock.
  - `visit-report.ts`, `applyReport`: the first report on a visit wins; the same report sent again, compared field by field, keeps the first time and worker, filling in the worker only when the first report had none; a different one is refused. `report` of both stores sets off nothing on a repeat: no effects and no step of the walk.
  - `run-settling.ts`, `settled` and `reopened`: a finished run refuses a second settle; reopening clears the outcome, reason and finish time, and gives nothing for a run still open.
  - `writeReport`, `settleRun` and `reopenRun` (`sql.ts`) lock the row (`select ... for update`), call the function, then write what it returns.
  - A run started by another run takes that run's schedule unless it names its own (`AssemblyRunStore.start`).
  - Filters over many rows (claims, lists, the conversation to resume, the visits a start by hand closes) stay in SQL.
- `dispatch-brief.ts` has `DispatchBriefs.briefFor`: a visit's needs for a machine. Values come from the brief the visit froze. Files and git repos are placed from the bag through the node's `bind`, a git need at the sha the visit was promised.

### Blobs, records and costs

- `blobs.ts` has `BlobsStore`: `put` (content-addressed by sha256, idempotent, refuses over the 64 MB cap and never truncates), `get`, `putForVisit` and `wasUploadedBy`, which record and tell which visit stored a blob, and `reapUnreferenced(storedBefore)`, which deletes and returns every hash stored before that date that no start item, produced item, `sessionRef`, `produced` or `session` record, `storedRef` of any record, line definition file or upload of a visit still open names. The age protects an upload made with the service token, which nothing names until a report or a start does. `BlobStorage` is its port. `blob-caps.ts` holds what every blob store decides before saving (the 64 MB blob cap, the 256 MB archive cap, the archive's `application/gzip` type), so a store only says where the bytes go. `memory-blobs.ts` has `MemoryBlobStorage`, the same port in memory; it hands out copies, and its `reapUnreferenced` asks the run, record and definition states which blobs they name (`memory-named-blobs.ts`).
- `records.ts` has `RecordsStore`, a visit's own `log`/`turn`/`llm_call` trail over `station_run_records`. `append` assigns each record the next `seq` for its own (visit, kind), one insert per kind inside one transaction. An advisory lock (`pg_advisory_xact_lock` on the visit) serializes concurrent appends. It refuses a body over 64 KB with a `Refusal` and never truncates. `list` pages forward by `seq` (`{ after, limit }` in, `{ items, nextCursor }` out). `latest` is a visit's newest record of a kind, and `allForVisits` is every record of a kind for many visits in one query, a map with no entry for a visit that has none. `RecordTrail` is its port. `record-caps.ts` holds the body cap and the per-kind grouping both trails share. `memory-records.ts` has `MemoryRecordTrail`, the same port in memory: it keeps bodies in JSON form as jsonb does, and hands out copies.
- `costs.ts` has `CostsStore.summary`: cost and tokens in and out summed in SQL over `llm_call` records, joined to `station_runs`, `assembly_runs` and `definitions` for repo, line, station and model. It groups by day, line, station, model, run or billing mode, and filters by any of repo/line/station/since/until. A visit counts as missing cost when it has an agent definition hash and a report but no `llm_call` record with a numeric `costUsd`. A visit's station is the id its line names for the node, so two stations with one body are priced once (`costs-station-sql.ts`). `CostLedger` is its port; `memory-costs.ts` has `MemoryCostLedger`, the same port over the in-memory records, folded by `memory-cost-fold.ts`. What an `llm_call` body says (models named, a stated cost) is read in SQL by `costs.ts` and by `llm-call.ts` for the in-memory stores.
- `schedules.ts` has `SchedulesStore`, which queues through the `EventQueue` port, so the same class serves both stores. `clusters.ts` has `ClusterRegistry`, the port `ClusterStore` implements; `memory-clusters.ts` has `MemoryClusterStore`. The live window, the changed event, the pending-change check and the presence fold are shared functions both call.
- `worker-claims.ts` has `PgWorkerClaims`, which stamps every tag a claim offers with the claimer and the store clock (`record`, an upsert per tag) and lists them by tag (`list`). `WorkerClaims` is its port; `memory-worker-claims.ts` has `MemoryWorkerClaims`, the same port over a Map that `createMemoryStores` keeps outside the snapshot, so a restart forgets it.
- Text keys sort by code point on both stores: Postgres orders them `collate "C"`, and memory compares with `compareText` (`memory-collation.ts`). That includes definitions listed by id.

## Testing

`npm test -w @floor/store` needs no Docker: the shared suites run on the in-memory store and the Postgres-only files are skipped. With `FLOOR_TEST_PG=1` they all run on Postgres too, as CI does on every pull request. The queue's correctness lives in the SQL (`FOR UPDATE SKIP LOCKED` has no in-memory stand-in), so run that before pushing a store change. One command stands up a dedicated container, separate from any other Postgres you run locally.

```
npm test -w @floor/store                    # memory only, no Docker
npm run db:up                               # from the repo root; floor-postgres on :5433
FLOOR_TEST_PG=1 npm test -w @floor/store    # memory and Postgres
```

`testsOnPostgres` (`src/test-database.ts`) reads the flag; `describeOnPostgres` (`src/pg-test-pool.ts`) gates a Postgres-only describe, and the global setup contacts no database without it.

The suites run in databases of their own, one per vitest worker, named `floor_test_<suite>_h<host>_r<pid of the vitest run>_w<worker>` (`<host>`: 8 hex of the host name's sha256) and created on first use, so test files run in parallel and two runs at once never share one. Every suite truncates its tables between tests, which on the database a floor is running against would delete its runs from under it. The global setup (`testDatabasesSetup` in `src/test-database.ts`) drops the run's databases when it ends and, at its start, those of this host's runs whose process is gone (another host's are never touched), so a crashed run leaves them only until the next one. A database it cannot drop is named in a warning, and the rest are still dropped. A suite name other than lowercase letters is refused, since its databases would never match the sweep. A run killed outright leaves its databases until then. `FLOOR_TEST_DATABASE_URL` overrides the server and the base name, by default `postgres://postgres:floor@localhost:5433/floor_test`; outside vitest the suites' URL is that one unchanged.

### Shared suites

`store-harness.fixtures.ts` lists the store implementations (memory, and Postgres with `FLOOR_TEST_PG=1`) and `describeOnEachStore` runs a suite body once per entry that provides every store the suite `needs`, titled "<suite> on <name>". The memory entry is `createMemoryStores()` (`memory-stores.ts`), the same wiring a floor on in-memory stores uses.

### Snapshot of the in-memory stores

The in-memory state holds Maps, Buffers and Dates, so it is written through `memory-json.ts`: those are tagged (`$map`, `$bytes`, `$date`), and a user key that starts with `$` is written with one more `$`, so data shaped like a tag comes back as written. `memory-snapshot.ts` has `saveSnapshot` (to a temp file beside the target, then renamed over it, so a failed write leaves the old file whole) and `loadSnapshot` (no file starts empty; a file that is not JSON or not a state starts empty with a warning; any other read error is thrown). `stopRunningAgents` then fails every agent visit still open with "Studio stopped"; human and service visits stay open. `memory-snapshot-autosave.ts` has `persistMemoryStores`: every store call schedules a save after a quiet delay, written only when the state differs from the last save, one write at a time; `flush()` saves now, `close()` stops.
A shared suite seeds and checks only through store methods, so an in-memory store plugs in without a test change.

A suite that also needs the run or definitions store says so with `describeOnEachStore(title, body, { needs: ["runs", "definitions"] })` and runs only on implementations that provide them; without `needs` a suite uses only `events`.

| Test files | Kind |
| --- | --- |
| `events*.test.ts` | shared suite (converted); the event suites run on both the Postgres and the in-memory store |
| `blobs` (put, putArchive, get), `records`, `definitions` | shared suite (converted); run on both the Postgres and the in-memory store |
| `assembly-run-store*` (but the two below), `blobs-reap`, `dispatch-brief`, `open-visit-fresh`, `line-files` | shared suite (converted); run on both the Postgres and the in-memory store |
| `assembly-run-store-read-pg` | Postgres only: two tests rewrite rows with SQL, to put runs within one millisecond and to order two open visits |
| `outside-events`, `run-journal` | shared suite (converted); run on both the Postgres and the in-memory store |
| `clusters`, `worker-claims`, `schedules`, `costs`, `costs-by-model`, `run-metrics`, `assembly-run-store-model` | shared suite (converted); run on both the Postgres and the in-memory store |
| `metrics-sql` | Postgres only: the histogram query itself |
| `run-notifier-shared` | shared suite; run on both the Postgres and the in-memory store |
| `lease`, `migrate`, `database-probe`, `run-notifier` | Postgres only: advisory locks, schema, LISTEN/NOTIFY, a lost connection |
| `agent-presence`, `memory-events`, `memory-blobs`, `memory-records`, `memory-definitions`, `event-match`, `event-retry`, `run-settling`, `visit-report`, `model-availability`, `provider-credit`, `repo-name`, `resolve`, `run-args`, `run-cursor`, `start-args`, `template`, `memory-stores`, `memory-collation`, `memory-lease`, `memory-snapshot`, `memory-snapshot-autosave` | no database |
