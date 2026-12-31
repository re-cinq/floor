# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store and the sink, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `specs` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

`blobs/` replays the blob routes and the reap through the real routes and the floor's loop, so it builds what `apps/api` imports: the packages of the `specs` job are enough. No forbidden upload is tried in `upload.maude`: the route takes an upload from any visit whose token still lives, while the model uploads only while the visit is open. The reap reader leaves out `startArrived`, `runEvent`, `visitAbort` and `unattendedVisits`, which are about starting and walking runs and say nothing of a blob, and `sweepReplica`: the one replica of the model holds the lease from the start, and the loop takes it only at its first pass.

`event-queues.ts` gives the memory and the Postgres event queue on a clock of the replay's own.

`ending/` leaves out `unattendedVisits`: no store keeps that count of a walk, which derives it from the visits each time. Its two checks of a start make no run working, so that the walk past a start is not replayed.

`station-contract/` replays which outcomes a report posted to `POST /events` may carry, and `dispatch/listed*` how the sink reads the outcome from an agent's result, both on one open visit under the floor's routes and loop (`walked-run.ts`). The table of `listed` builds the text of the agent's result from the markers of the rule's `agentResult`. Neither tries forbidden calls: their models forbid calls only to keep their worlds small (one refusal or repeat in a world, a throw at the inspector alone, one result of an agent, APPROVED after CHANGES_REQUESTED only where that outcome is listed), and the floor takes those calls. Both readers leave out `startArrived`, which only keeps a run from being started; the reader of `listed` also leaves out `agentResource`, which is the cluster's, and `runEvent` and `visitAbort`, which tell others of a cancel and say nothing of an outcome.

A put of a station with `outcomes: []` (`station-contract:D2`) has no replay: the model only says the status the put answers, and `testModel` replays rules and operators, not sayings. `apps/api/src/routes/station-outcomes.test.ts` holds it. `station-contract:P7`, that the store's own reports are not checked, is a scenario with no rule, so nothing of it is replayed either.
