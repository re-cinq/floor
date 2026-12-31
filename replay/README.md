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

`starting/subjects.maude` asks for a respelled start only while a run is open, because the model has no rule for one that begins a run on a free subject, and `testModel` would read that call as forbidden. `definitions/archived-starts.maude` counts a 400 as a start turned away and does not compare the words of the refusal. Its clock goes on a millisecond with each call, which is how the reader tells a retired version from one that a second archiving archived.

`routing/` replays what a cancel drops from the queue and what it leaves, through the stores, a worker's claims and the dispatcher. It adds a queued node start, which the routing models have no fact for. It leaves out a report posted after the cancel, which the code takes and the model does not walk.

`events/reports.maude` posts a visit's report, and another event under its key, to `POST /events`. The route refuses the key of any visit id and the model only that of a visit the floor has, so the table makes no such post for the visit it lacks; one equation counts a repeated refusal once, which bounds the mutants of that rule.

`schedules/` posts under the key of a schedule's next occurrence, then handles the tick. The line on the tick wants an argument it lacks, so no handling starts a run; the failed handling is the two store calls the loop makes around an error; the table posts and deletes only where the model has a tick or a schedule, since the route refuses the key and drops a gone schedule's ticks either way.

`security/` replays the git credential a pod trades its visit token for, through the real route and a stand-in provider over HTTP, while the run is cancelled or walks to an end. It leaves out the rules of a failed first visit and of a second node that cannot be opened: only the first visit of the first round holds a token, so no credential is asked for past them. The reader leaves out `startArrived`, `unattendedVisits` and `edgeTaken`, which are about starting and walking runs.

`agent-pods/conversations.maude` replays which conversation a visit resumes, as its brief says it. A visit that has reported asks for no brief in this replay, since the route answers it 409 while the store still reads one. In the "cancelled" start a start by hand of another node comes between, because the store picks the conversation of a visit before it closes the open visits of a cancelled run.

`live/` replays viewers of a run's feed through the real server and live socket, on memory stores. The read of a run is held until a step lets it go, so that viewers open together and one leaves during the read, and the replay of the journal is held for good, so the rules past it are not replayed. On memory a refused try at listening is put in front of the store's notifier; with `FLOOR_TEST_PG=1` the Postgres notifier listens under a role that is not let in, which alone shows that a try that failed is forgotten. The reader leaves out `startArrived`, `runEvent`, `journalled` and `liveSettledFrame`: they are about the walk and the frames past the replay.
