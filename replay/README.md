# Replaying the models against the code

`npm run specs:replay` runs the steps a model under `specs/` allows against the store and the sink, and the calls it forbids, with [`testModel`](https://re-cinq.github.io/spec-proof/reference/test-model/). It needs Maude (`MAUDE`, or `maude` on the path) and the packages that the store and the sink import, built (`npm run build`, or the list in the `specs` job of `ci.yml`). `FLOOR_TEST_PG=1` replays on Postgres too, and `SPEC_PROOF_REQUIRED=1` fails a run without Maude in place of skipping it.

An area is a folder of its own: a `.maude` check file that includes the rules of `specs/` and adds only its starts, a `*.replay.test.ts` that calls `testModel`, a table from each rule to the call that does that step, and a reader that says what the store holds. `npx spec-proof steps <check file> <module>` lists the rules and steps. Keep a check file small: every step is a test.

Rules that are one call of the code must share one function in the table, with the same parameter names, or `testModel` tries the call of one rule where only the other allows it and reports it as not refused.

`blobs/` replays the blob routes and the reap through the real routes and the floor's loop, so it builds what `apps/api` imports: the packages of the `specs` job are enough. No forbidden upload is tried in `upload.maude`: the route takes an upload from any visit whose token still lives, while the model uploads only while the visit is open. The reap reader leaves out `startArrived`, `runEvent`, `visitAbort` and `unattendedVisits`, which are about starting and walking runs and say nothing of a blob, and `sweepReplica`: the one replica of the model holds the lease from the start, and the loop takes it only at its first pass.

`event-queues.ts` gives the memory and the Postgres event queue on a clock of the replay's own.

`ending/` leaves out `unattendedVisits`: no store keeps that count of a walk, which derives it from the visits each time. Its two checks of a start make no run working, so that the walk past a start is not replayed.

`line-check/` puts a line of each shape of `specs/line-check` through the real route and walks it through the store. `routeAccepts` is an operator of its check file, which says `lineAccepted` for those shapes alone, since the model says false of the lines of other specs only because it does not walk them. A line the route refuses is stored directly, as one stored before the check refused it. `cycles.maude` replays the puts of the cycles of `specs/assembly-lines/checking.maude`; what a refusal named is kept by the table, for the floor keeps none of it. The reader of the walks leaves out `unattendedVisits`, as `ending/` does. `testModel` compares states only, so it judges no statement (`lineLeavesToRun` is read by one) and no saying: two edges on one outcome, a fan-out body that needs no item and two nodes with one start event are left to the tests of `packages/assembly-lines`.

`placeholders/` replays the open of a node that requires `previous_error`, and then `previous_failures`, on its first visit and on a retry. The model says that the node opens and has no fact for what the visit is given, so the table asks that itself after the open. The reader leaves out `unattendedVisits`.
