# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store, the sink, the API process and the cluster agent, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `replays` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, as `replays-on-postgres.yml` does every Monday, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

## Replaying on Postgres

The database of `npm run db:up` waits for the disk at each commit, and every step empties the floor. One that does not wait, and is thrown away after, takes a fraction of the time:

```sh
docker run -d --rm --name replay-postgres --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=floor -e POSTGRES_DB=floor -p 5434:5432 pgvector/pgvector:pg16 -c fsync=off -c synchronous_commit=off -c full_page_writes=off
FLOOR_TEST_PG=1 FLOOR_TEST_DATABASE_URL=postgres://postgres:floor@localhost:5434/floor_test npm run specs:replay -- replay/sweep
```

## What nothing replays

`npm run specs:replayed` runs every replay and fails when a rule or a fact of the models is neither replayed nor left out with a reason. CI splits the replays over shards and judges the records of all of them in one job (`npm run specs:replayed -- <folder of records>`, written by a run with `SPEC_PROOF_REPLAYED_TO` set to that folder), so a new rule in a model needs its replay, or its reason, in the same change.

## What a replay leaves out

`testModel` fails on a fact that no reader returns, on a rule with no function in the table, and on a call that the model forbids and the code takes. What a replay leaves out on purpose stands in the `leftOut` of its `*.replay.test.ts`, under `facts`, `rules` or `forbiddenCalls`, with the reason beside it, so this page does not repeat it. A reason names what the code lacks or the replay that covers the case. It never explains away a difference: when the code and the model disagree, the spec decides, and the side that contradicts it is corrected.

`testModel` compares states only. It tests no saying, such as the status a route answers, and no scenario; the tests the specs link hold those.

## How the areas are set up

Each check file says in its first lines what it replays. What is not plain from the files:

- **`event-queues.ts`** gives the memory and the Postgres event queue on a clock of the replay's own.
- **`agent-pods/fallback`, `security/tokens`** run the real server and loop of `floor.ts`, on a clock of the replay's own. A gateway token counts as good only when it lives as long as the visit token beside it.
- **`agent-pods/conversations`**: in the "cancelled" start a start by hand of another node comes between, because the store picks the conversation of a visit before it closes the open visits of a cancelled run.
- **`blobs/`** goes through the real routes and the floor's loop, so it builds what `apps/api` imports; the packages of the `replays` job are enough. In `seeding.maude` a refusal counts only when it names a file of the line with the line's hash, and no start leaves two files both missing and not replaced, since the model allows a refusal naming either and the code names one.
- **`cluster-agent/`** replays nothing itself. It wires the classes of `apps/cluster-agent` as its `index.ts` does, over an in-memory Kubernetes (`MemoryKube`) and the floor's own server, for `distribution/`, `secrets/` and `sweep/`. One tick is one turn of the real claim loop, and a held request stops it between two steps of a model.
- **`costs/missing`** says a priced call as often as the cost of the run counts its dollar, so on Postgres a visit counted twice for a twin station is seen.
- **`costs/prices`, `open-price`, `later-price`** post the cost events of a cancelled run's open visit and read what the late report that ends it was priced at. The visit keeps the prices of the definition it opened with, also when a price is stated while it is open.
- **`definitions/archived-starts`** counts a 400 as a start turned away and does not compare its words. Its clock goes on a millisecond with each call, which is how the reader tells a retired version from one that a second archiving archived.
- **`definitions/deleting`** runs `refused-opens.maude` too. Every put, of a description or a new version, brings back what was archived.
- **`definitions/bodies`** has one start per body the model posts, and the same bodies as a cluster reports them.
- **`dispatch/local`** runs the real claim loop and `LocalCliLauncher` with a fake CLI, and counts the CLIs alive.
- **`dispatch/listed`, `station-contract/reports`** share one open visit under the floor's routes and loop (`walked-run.ts`). The table of `listed` builds the text of the agent's result from the markers of the rule's `agentResult`.
- **`dispatch/services`** runs the service loop of the station SDK over the floor's own server. A file holds one module with starts, so each start has a file of its own.
- **`dispatch/redelivery`** runs the cluster agent's claim loop and its Kubernetes launcher against a fake API server, which keeps the Agents between two deliveries.
- **`distribution/`**: `cluster-work` and `registering` call the routes a cluster agent calls. `distributing`, `recipes`, `recipe-pushes`, `recipe-put-back` and `gateway-recipes` run the cluster agent itself. The routes have two check files, `cluster-work.maude` and `cluster-change.maude`, because the model claims a dispatch and a changed agent definition in separate steps, and one claim of the route may answer both. In `registering.maude` the cluster was seen at minute 0 of a clock that never moves, since a registration sets the last-seen time in the code alone. A push applies the base recipe before its variants, so the other order, which the model allows, is not driven.
- **`errors/`** sends every request of a place in one step and records each different way they were answered, so one request that answers otherwise fails the step.
- **`events/reports`**: the route refuses the key of any visit id, the model only that of a visit the floor has, so the table makes no such post for the visit it lacks.
- **`fan-out/`**: the floor works out the fold of a round from its visits whenever it is asked, so the reader says only the rounds the walk had gone on from when a person cancelled the run. The start of a second round cancels the run at its join before the source is started by hand, since that start closes the join only of a run that had ended.
- **`health/`** starts real processes of `apps/api`, forked from one that has its modules loaded (`zygote.mjs`), on a fake Postgres that speaks the wire protocol (`fake-database.ts`), because a replica that migrates, waits for the lock or loses its database has to do so as a process. The fake drops a starting replica's connection at the step that says it lost its database, and a serving one's at the outage itself.
- **`line-check/`** stores a line the route refuses directly, as one stored before the check refused it. What a refusal named is kept by the table, for the floor keeps none of it.
- **`live/feed`** holds the read of a run until a step lets it go, so that viewers open together and one leaves during the read. On memory a refused try at listening is put in front of the store's notifier; with `FLOOR_TEST_PG=1` the Postgres notifier listens under a role that is not let in.
- **`live/following`** reads the journal feed one entry after the viewer's cursor and opens no socket. The other replays of `live/` open real sockets, and a read of the journal gives them one entry, so that a step of the model is one frame.
- **`local-floor/agents`** runs the local agents with a fake CLI, and `local-floor/saved` starts a floor from a state file, so it runs on memory alone.
- **`placeholders/`**: the model says that the node opens and has no fact for what the visit is given, so the table asks that itself after the open.
- **`records/`, `run-reads/`**: the limits -1, 1.5 and `abc` count as answered 200 only when the page is the one the default gives.
- **`routing/stopping`** adds a queued node start, which the routing models have no fact for.
- **`schedules/puts`**: a put that fails halfway is the real put on a queue that refuses its one enqueue. The clock stands six hours past the midnight of the last tick the loop has taken, so that the next occurrence is the one the model counts to. A tick of a trigger is told from a cadence tick by not naming a midnight.
- **`starting/subjects`** asks for a respelled start only while a run is open, because the model has no rule for one that begins a run on a free subject.
