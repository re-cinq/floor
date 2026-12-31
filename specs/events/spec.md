# Events

Every change to a run arrives as an event in one queue, and the floor's loop applies it through the store. This spec says who may post which event, when two posts are one event, how the loop handles an event until it is acked or dead, and how long a run's events are kept. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and [api_sketch](../../docs/api_sketch.md) lists the routes.

## Posting

- An event posted with a dedupe key that an event already holds is that same event, and no second event is enqueued.
- An `internal.*` event is posted by the store and by no one else: the store posts `internal.run.settled` when a run settles, and `POST /events` refuses an `internal.*` event with 403.
- `POST /events` refuses a `schedule.<name>.tick` event with 403, because the schedule posts its own.

## The visit an event came from

- Every event that a visit's report enqueues names that visit as its cause.

## The loop

- The floor's loop runs only on the instance that holds the single-instance lease, and the lease is checked before every pass.
- The loop claims an event that is due and is not acked, dead or dropped, dispatches it by its name to a handler, and acks it when the handler succeeds.
- A handling that fails counts an attempt and the event is tried again after a backoff, and after 8 attempts the event is dead.
- A refusal from the store is never retried, and the event is dead at once.
- A dead event stays visible, and a person can retry it.
- A claim that is more than 5 minutes old can be claimed again, which is how an event survives a crash of the loop.
- An event that has no handler and that no assembly line starts on is acked and counted.

## Retention

- The events of a run are kept while the run is open and for 30 days after it settles, and the age counts from the run settling, never from the event.
- An `internal.*` event is never deleted.
- An event that belongs to no run is never deleted.
