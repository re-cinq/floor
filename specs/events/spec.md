# Events

Every change to a run arrives as an event in one queue, and the floor's loop applies it through the store. This spec says who may post which event and what `POST /events` answers, when two posts are one event, how the loop handles an event until it is acked or dead, and how long a run's events are kept. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) lists the routes, and the website's page [events](../../website/src/content/docs/concepts/events.md) says the same for whoever posts one. The events a happening of a run carries are in [routing](../routing/spec.md), the claims of workers are in [dispatch](../dispatch/spec.md), and the tick of a schedule is in [schedules](../schedules/spec.md).

## Posting

- An event posted with a dedupe key that an event already holds is that same event, and no second event is enqueued.
- `POST /events` answers 201 with the event, and a post that repeats a dedupe key is answered 201 with the event that already holds the key.
- `POST /events` refuses a post without a payload with 400.
- An event posted with `availableAt` is not available to the loop before that time.
- An `internal.*` event is posted by the store and by no one else, and `POST /events` refuses one with 403.
- The store posts `internal.run.started` when a run starts and `internal.run.reopened` when a start by hand reopens a settled run.
- `GET /events` requires at least one of `since`, `name`, `run` and `station-run`.

## Reports posted as events

- A `station_run.reported` posted to `POST /events` is checked at once, and one that is refused queues nothing.
- `POST /events` answers 404 for a `station_run.reported` that names a visit the floor does not have.
- `POST /events` answers 400 for a `station_run.reported` whose payload is not a report, whose `runId` is another run's, whose node is not in the line or is a marker, or whose outcome or produced name the station does not declare.

## The visit an event names

- The events `station_run.dispatch`, `station_run.abort` and `station_run.reported` name the visit they are about.
- Every event that a visit's report enqueues names that visit as its cause.

## The loop

- The floor's loop runs only on the instance that holds the single-instance lease, and the lease is checked before every pass.
- The loop claims an event that is due and is not acked, dead or dropped, dispatches it by its name to a handler, and acks it when the handler succeeds.
- A handling that fails counts an attempt and the event is tried again after a backoff, and after 8 attempts the event is dead.
- A refusal from the store is never retried, and the event is dead at once.
- A valid post is accepted even when the assembly line that starts on it cannot start, and the event is then dead with the refusal as its last error.
- A dead event stays visible with the time it died and its last error, and a person can retry it.
- A claim that is more than 5 minutes old can be claimed again, which is how an event survives a crash of the loop.
- An event that has no handler and that no assembly line starts on is acked and counted.

## Retention

- The events of a run are kept while the run is open and for 30 days after it settles, and the age counts from the run settling, never from the event.
- An `internal.*` event is never deleted.
- An event that belongs to no run is never deleted.

## Known limits

- An event that starts an assembly line with no subject starts it twice when its ack is lost after the start, because a run has no dedupe key.
- A start by hand whose ack is lost after the run it reopened has settled again reopens that run a second time.
