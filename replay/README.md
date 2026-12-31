# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store and the sink, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `specs` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

`blobs/` replays the blob routes and the reap through the real routes and the floor's loop, so it builds what `apps/api` imports: the packages of the `specs` job are enough. No forbidden upload is tried in `upload.maude`: the route takes an upload from any visit whose token still lives, while the model uploads only while the visit is open. The reap reader leaves out `startArrived`, `runEvent`, `visitAbort` and `unattendedVisits`, which are about starting and walking runs and say nothing of a blob, and `sweepReplica`: the one replica of the model holds the lease from the start, and the loop takes it only at its first pass.

`event-queues.ts` gives the memory and the Postgres event queue on a clock of the replay's own.

`ending/` leaves out `unattendedVisits`: no store keeps that count of a walk, which derives it from the visits each time. Its two checks of a start make no run working, so that the walk past a start is not replayed.

`costs/missing.maude` replays the missing cost of a visit and its price against the run, record and cost stores. Its run is cancelled from the start with its agent visit open: the floor numbers the visits of the second station after the round of the first, which the model does not, so no walk past a report of the first station fires, and a report on that visit comes through `report-arrives-on-settled-run`. A priced call is said as often as the cost of the run counts its dollar, so a visit counted twice for a twin station is seen, on Postgres. The reader leaves out `unattendedVisits`, which no store keeps.
