# Events

Every change to a run arrives as an event in one queue, and the floor's loop applies it through the store. This spec says who may post which event and what `POST /events` answers, when two posts are one event, how the loop handles an event until it is acked or dead, and how long a run's events are kept. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) lists the routes, and the website's page [events](../../website/src/content/docs/concepts/events.md) says the same for whoever posts one. The events a happening of a run carries are in [routing](../routing/spec.md), the claims of workers are in [dispatch](../dispatch/spec.md), and the tick of a schedule is in [schedules](../schedules/spec.md).

## Posting

- An event posted with a dedupe key that an event already holds is that same event, and no second event is enqueued.
- `POST /events` answers 201 with the event, and a post that repeats a dedupe key is answered 201 with the event that already holds the key.
- `POST /events` refuses a post without a payload with 400.
- `POST /events` refuses with 400 a dedupe key that begins with `schedule:`, `station_run.` or `internal.`, which are the keys the floor builds for its own events, except the key that names the visit of the report it is posted with. ([validated by answers 400 and queues nothing for a $prefix key posted by $caller](../../apps/api/src/routes/events-reserved-keys.test.ts#L103), [validated by answers 400 and queues nothing for a manual.tick naming the visit under station_run.reported:<that visit>](../../apps/api/src/routes/events-reserved-keys.test.ts#L133))
- An event posted with `availableAt` is not available to the loop before that time.
- An `internal.*` event is posted by the store and by no one else, and `POST /events` refuses one with 403.
- The store posts `internal.run.started` when a run starts and `internal.run.reopened` when a start by hand reopens a settled run.
- `GET /events` requires at least one of `since`, `name`, `run` and `station-run`.
- A dedupe key stays with its event while the floor keeps the event, so a post that repeats the key of an acked, a dead or a dropped event that has not been deleted is answered with that event and enqueues nothing. ([validated by returns the $state event and enqueues nothing when an enqueue repeats its dedupe key](../../packages/store/src/events-dropped-dedupe-key.acceptance.test.ts#L63), [validated by answers 201 with the $state event and enqueues nothing when a post repeats its dedupe key](../../apps/api/src/routes/events-dedupe.test.ts#L41))
- `GET /events` lists the events oldest first, 50 to a page unless `limit` says otherwise and never more than 200, and it answers a `nextCursor`, to hand back as `since`, only when the page is full.
- `GET /events/{id}` answers the one event with its claim, its attempts, its last error and the times it was acked, died or was dropped, and it answers 404 for an id the floor does not have.
- An event posted with a `runId` belongs to that run: a cancel of the run drops it while nobody has claimed it, unless it is a report or an abort, and it is deleted with the run's other events. ([validated by writes a queued success report on its visit, leaving the run cancelled and retrospective unstarted](../../packages/store/src/events-cancel.test.ts#L92), [validated by drops a pr.labeled event posted with the run's id](../../packages/store/src/events-cancel.test.ts#L75), [validated by leaves a pr.labeled event of the run that floor-1 has claimed](../../packages/store/src/events-cancel.test.ts#L83), [validated by still hands the worker the abort of a visit reported before the cancel](../../packages/store/src/events-cancel.test.ts#L119), [validated by deletes the events of a run that settled before the cutoff, and counts them](../../packages/store/src/events-retention.test.ts#L58))

## Reports posted as events

- A `station_run.reported` posted to `POST /events` is checked at once, and one that is refused queues nothing.
- `POST /events` answers 404 for a `station_run.reported` that names a visit the floor does not have.
- `POST /events` answers 400 for a `station_run.reported` whose payload is not a report, whose `runId` is another run's, whose node is not in the line or is a marker, whose outcome is neither `failed` nor one the station declares, or whose produced name the station does not declare. ([validated by answers 400 and queues nothing for a report with no outcome](../../apps/api/src/routes/events.test.ts#L326), [validated by posts a report whose runId is another run's](../../apps/api/src/routes/events.test.ts#L363), [validated by refuses a report from node ghost, which the line does not have](../../packages/assembly-lines/src/report-check.test.ts#L33), [validated by answers 400 and queues nothing for a report on a visit at the marker node done](../../apps/api/src/routes/events.test.ts#L345), [validated by answers 400 and queues nothing for a report of outcome shipped, which station publisher does not declare](../../apps/api/src/routes/events.test.ts#L314), [validated by answers 201 to a report of failed and takes $edge](../../apps/api/src/routes/events-failed.test.ts#L52), [validated by answers 400 and queues nothing for a report producing extra](../../apps/api/src/routes/events.test.ts#L320))
- A payload is a report when it names its visit by a UUID, carries an outcome that is not empty, and every item it produced is text.
- A `station_run.reported` that is posted belongs to the run of the visit it names, whatever `runId` the post left out.
- `POST /events` answers 201 for a report on a visit that has already reported and for a report on a visit whose run has ended.
- `POST /events` answers 500 for a report on a visit whose station version or line version the floor no longer holds.
- A `station_run.reported` posted with the dedupe key `station_run.reported:<visit id>` of the visit it reports on is queued for the loop once `POST /events` accepts it, because no other event may be posted with that key. ([validated by queues the client's report after a manual.tick under station_run.reported:<visit> was refused with 400](../../apps/api/src/routes/events-reserved-keys.test.ts#L121))

## The visit an event names

- The events `station_run.dispatch`, `station_run.abort` and `station_run.reported` name the visit they are about.
- Every event that a visit's report enqueues names that visit: an event about the visit itself, which is `station_run.abort` or `internal.cost.missing`, under `visitId`, and every other one as its cause under `causedBy`.

## The loop

- The floor's loop runs only on the instance that holds the single-instance lease, and the lease is checked before every pass.
- The loop claims an event that is due, is not acked, dead or dropped and is not a worker's to claim, dispatches it by its name to a handler, and acks it when the handler succeeds.
- A handling that fails counts an attempt and the event is tried again after a backoff that starts at one second and doubles, and at the eighth failed attempt the event is dead, about two minutes after its first failure.
- A refusal from the store is never retried: the event is dead at once, and the refusal counts as one attempt.
- A valid post is accepted even when the assembly line that starts on it cannot start, and the event is then dead with the refusal as its last error.
- A dead event stays visible with the time it died and its last error, and nothing brings it back: the floor has no route and no method that retries a dead event.
- A claim that is more than 5 minutes old can be claimed again, which is how an event survives a crash of the loop.
- An event that has no handler and that no assembly line starts on is acked, and nothing counts it or tells it from any other acked event.
- `POST /events/{id}/fail` and `POST /events/{id}/ack` change only an event that is not yet acked, dead or dropped, so a dead event keeps its last error and the time it died. ([validated by keeps an event $state at 11:00 as it was when a call naming no worker $does it at 12:00](../../packages/store/src/events-settled.test.ts#L20), [validated by answers 204 to $settled of an event $state since 23:00 and leaves it as it was](../../apps/api/src/routes/events-settled.test.ts#L33))
- A pass of the loop drains the queue in at most 50 batches of 20 events, then sweeps when a sweep is due and reaps when a reap is due, so a queue that never empties cannot hold the sweep back.
- The loop handles the events of a batch one after the other, in the order of their ids.
- An instance that loses the lease during a pass finishes that pass, and only its next pass does no work.
- A pass that throws is tried again at the next poll, which comes 500 ms later by default.
- An instance that loses the database connection its lease is held on has lost the lease, and it runs no pass until it takes the lease again.
- A `station_run.reported` for a visit that already holds a different report is a refusal of the store, and the event is dead with `visit "<id>" already has a different report`.
- An event that starts several assembly lines gives each its turn: a line that refuses does not stop the others, and the event is then dead with every refusal in its last error.

## Retention

- The events of a run are kept until 30 days after the run settles, the age counts from the run settling and never from the event, and the events the retention deleted do not come back when the run is reopened.
- An `internal.*` event is never deleted.
- An event that belongs to no run is never deleted.
- An event of a run that settled more than 30 days ago is deleted whatever its standing, even when it was never acked.
- An event that names a run the floor does not hold is never deleted.

## Known limits

- An event that starts an assembly line with no subject starts it twice when its ack is lost after the start, because a run has no dedupe key.
- A start by hand whose ack is lost after the run it reopened has settled again reopens that run a second time.
- An event that starts several assembly lines and fails on one of them for a reason that is not a refusal is tried again whole, so a line with no subject that had already started starts again on every retry.
- An event that answered a waiting visit and then cannot start an assembly line that declares it is dead, though its answer was written.
