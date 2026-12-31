# Schedules

A schedule posts a predefined event on a cadence, and that event, its tick, starts an assembly line. This spec says what a schedule holds, what its routes do, how a tick is handled and how a run remembers the schedule that started it. It builds on the [runs](../runs/spec.md) spec, and the design pages [api_sketch](../../docs/api_sketch.md), [assembly_run_storage](../../docs/assembly_run_storage.md) and [decisions](../../docs/decisions.md) hold the details.

## A schedule

- A schedule is a name, a cron and an event payload, and it holds exactly one pending event.
- Only the service token may use the routes of schedules.
- `POST /schedules` makes a schedule and enqueues its first occurrence.
- `PUT /schedules/{id}` replaces the one pending event with one that carries the new body, whether or not the cron changed.
- A pending event that is dropped gives up its dedupe key, so a schedule that is put again with its cron unchanged has its new pending event at the same occurrence.
- `DELETE /schedules/{id}` drops the schedule's one pending event.
- `POST /schedules/{id}/trigger` enqueues one extra instance of the schedule's event now.
- `GET /schedules/{id}` includes the time at which the pending event is due.

## Ticks

- The tick of a schedule is the event `schedule.<name>.tick`, and only the schedule posts it: one posted to `POST /events` is refused with 403.
- Handling a tick enqueues the schedule's next occurrence first, and only then starts the assembly line that declares the tick as its `start.on`.
- A tick whose assembly line cannot start is dead-lettered with the refusal as its last error, which costs that one tick, because the next occurrence is already pending.
- A tick that is retried after any other error enqueues nothing twice, because an occurrence is one event by its dedupe key.

## Remembering the start

- A run that the tick of a schedule started remembers the name of that schedule, and a run that a service started remembers none.
- A run that another run started is remembered as started the way that run was, so the name of a schedule passes on to every run its runs start.
- A start made with the service token is a service's, even when a station of a scheduled run makes it.
- A start that joins an open run leaves that run as it began.
