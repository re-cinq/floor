# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store and the sink, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `specs` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

`blobs/` replays the blob routes and the reap through the real routes and the floor's loop, so it builds what `apps/api` imports: the packages of the `specs` job are enough. No forbidden upload is tried in `upload.maude`: the route takes an upload from any visit whose token still lives, while the model uploads only while the visit is open. The reap reader leaves out `startArrived`, `runEvent`, `visitAbort` and `unattendedVisits`, which are about starting and walking runs and say nothing of a blob, and `sweepReplica`: the one replica of the model holds the lease from the start, and the loop takes it only at its first pass.

`blobs/seeding.maude` starts a line that ships files through the start route, or by an event where only an event fills an item, and reads the bag back. Its reader leaves out no fact; the items the caller passes, the shas and the event's fills are said back from what the replay still holds of the request. A refusal counts only when it names a file of the line with the line's hash. No start leaves two files both missing and not replaced, since the model allows a refusal naming either and the code names one.

`agent-pods/fallback.maude` and `security/` run the real server and loop of `floor.ts`, on a clock of the replay's own. The sink keeps a `log` record of every end, the repeated one too, which no rule adds, so the fallback reader leaves it out. The security replay counts a gateway token as good only when it lives as long as the visit token beside it.

`event-queues.ts` gives the memory and the Postgres event queue on a clock of the replay's own.

`ending/` leaves out `unattendedVisits`: no store keeps that count of a walk, which derives it from the visits each time. Its two checks of a start make no run working, so that the walk past a start is not replayed.

`distribution/` replays what a cluster agent may claim and read, on its cluster's own token and on the service token, through the routes. It plays the agent itself, so nothing here runs `apps/cluster-agent`. `reported-holding.maude` replays what a cluster reports to hold against the in-memory store and the dispatcher. The routes have two check files, `cluster-work.maude` and `cluster-change.maude`, because the model claims a dispatch and a changed agent definition in separate steps, and one claim of the route may answer both.

`fan-out/` gives no function to `fan-out-source-reports-without-list` (fan-out:L5) nor to `person-cancels-run`, has no start with a round before an empty one (fan-out:C1), and reads neither `unattendedVisits` nor `edgeTaken`, which the floor counts from the visits and stores nowhere; its reader numbers the join's visits by their order, as the model does, where the floor carries the body's iteration on to them.

`station-contract/brief*` replays a brief asked for late. Its start already holds `startArrived`, only so that no run is begun, and the reader leaves that fact out. The model asks only for the brief of an open visit while `briefFor` also answers a reported one, so the replay does not ask for those. K2 is a saying, which `testModel` does not test; `packages/store/src/dispatch-brief-given.test.ts` does.

`dispatch/aborts` replays the aborts of `aborts.maude` and `local.maude` through the claim, ack and fail routes, with two clusters that offer the same tags and the local agents. Every start is after the visit ended, by a report or a cancel, since no rule of a station of its own reports. The two rules of a cluster agent make no call for the local agents, whose claim of an abort is the step of `local-agents-abort`, and the two rules that stop a worker have no function. The reader leaves out `startArrived`, which every start holds only so that no run is started, `stoppedWorker`, `runEvent`, and `run` in the starts that hold no run.

`routing/abort-claims` replays the two claims of `routing/aborts.rules.maude`: by the worker that claimed the dispatch, and by another cluster that offers the same tags. Its start with no Agent has a dispatch claimed by a worker that names no cluster, because the floor gives the abort of a dispatch a cluster claimed to nobody else, with or without an Agent. The reader leaves out `startArrived`.
