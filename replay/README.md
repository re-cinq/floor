# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store and the sink, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `specs` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

`blobs/` replays the blob routes and the reap through the real routes and the floor's loop, so it builds what `apps/api` imports: the packages of the `specs` job are enough. No forbidden upload is tried in `upload.maude`: the route takes an upload from any visit whose token still lives, while the model uploads only while the visit is open. The reap reader leaves out `startArrived`, `runEvent`, `visitAbort` and `unattendedVisits`, which are about starting and walking runs and say nothing of a blob, and `sweepReplica`: the one replica of the model holds the lease from the start, and the loop takes it only at its first pass.

`event-queues.ts` gives the memory and the Postgres event queue on a clock of the replay's own.

`ending/` leaves out `unattendedVisits`: no store keeps that count of a walk, which derives it from the visits each time. Its two checks of a start make no run working, so that the walk past a start is not replayed.

`distribution/` replays what a cluster agent may claim and read, on its cluster's own token and on the service token, through the routes. It plays the agent itself, so nothing here runs `apps/cluster-agent`. `reported-holding.maude` replays what a cluster reports to hold against the in-memory store and the dispatcher. The routes have two check files, `cluster-work.maude` and `cluster-change.maude`, because the model claims a dispatch and a changed agent definition in separate steps, and one claim of the route may answer both.

`live/` replays viewers of a run's feed through the real server and live socket, on memory stores. The read of a run is held until a step lets it go, so that viewers open together and one leaves during the read, and the replay of the journal is held for good, so the rules past it are not replayed. On memory a refused try at listening is put in front of the store's notifier; with `FLOOR_TEST_PG=1` the Postgres notifier listens under a role that is not let in, which alone shows that a try that failed is forgotten. The reader leaves out `startArrived`, `runEvent`, `journalled` and `liveSettledFrame`: they are about the walk and the frames past the replay.
