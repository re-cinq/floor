# Schedules

A schedule posts a predefined event on a cadence, and that event, its tick, starts an assembly line. This spec says what a schedule holds, what its routes do, how a tick is handled and how a run remembers the schedule that started it. It builds on the [runs](../runs/spec.md) spec, and the design pages [api_sketch](../../docs/api_sketch.md), [assembly_run_storage](../../docs/assembly_run_storage.md) and [decisions](../../docs/decisions.md) hold the details.

## A schedule

- A schedule is a name, a cron, an optional timezone and an event payload, and it holds at most one pending cadence tick, besides an extra tick that a trigger sent and a tick that the loop is handling.
- A schedule that exists always has a tick that is pending or being handled, because only the handling of a tick enqueues the next one, unless a put of it failed halfway. ([validated by adds no second tick when put again on the 3rd while the tick of the 2nd is being handled](../../packages/store/src/schedules-repair.test.ts#L64), [validated by enqueues a pending event at the next occurrence](../../packages/store/src/schedules.test.ts#L13), [validated by leaves exactly one unacked tick, at the following occurrence, once the current one is acked](../../packages/store/src/schedules.test.ts#L107), [validated by leaves the next occurrence pending when the tick is refused for a start mapping its payload cannot fill](../../apps/api/src/engine/dispatcher.test.ts#L343))
- A put that fails after the new version is stored leaves the schedule with no pending tick, and the same put sent again enqueues it. ([validated by enqueues the one tick and answers created false after a put with $failed stored no tick](../../packages/store/src/schedules-repair.test.ts#L44), [validated by keeps the one overdue tick of midnight on the 2nd when put again on the 3rd](../../packages/store/src/schedules-repair.test.ts#L57))
- A schedule whose cron cannot be read or whose timezone the floor does not know is refused with 400, and its occurrences are worked out in its timezone, which is UTC when it names none.
- A cron may carry a sixth field for seconds, so a schedule can tick every second.
- The name of a schedule is not empty, so `POST /schedules` with an empty id is refused with 400. ([validated by is refused with 400 on $url for an id of $named, and stores nothing](../../apps/api/src/routes/blank-ids.test.ts#L39))
- No route reads, replaces, deletes or triggers a schedule with an empty name, because `/schedules/{id}` answers 404 for an empty id.

## The routes of schedules

- Only the service token may use the routes of schedules.
- `POST /schedules` makes a schedule and enqueues its first occurrence.
- `POST /schedules` under the name of a schedule that exists replaces it as a put does and answers 201, and `PUT /schedules/{id}` under a name the floor does not have makes the schedule.
- `PUT /schedules/{id}` with a new body drops every tick of the schedule that the loop has not claimed, an extra tick from a trigger included, and enqueues one pending tick that carries the new body, whether or not the cron changed.
- Putting a schedule with the body it already has changes nothing and leaves its pending tick in place.
- A tick that is dropped keeps its dedupe key, and the tick that replaces it at the same occurrence gets that key with a number after it, so a schedule that is put again with its cron unchanged has its new pending event at the same occurrence. ([validated by keeps the dropped tick's key with it while enqueuing a replacement tick when put again with the same cron](../../packages/store/src/events-dropped-dedupe-key.acceptance.test.ts#L125))
- `DELETE /schedules/{id}` archives the schedule and drops every tick of it that the loop has not claimed, an extra tick from a trigger included.
- `DELETE /schedules/{id}` answers 204, also for a name the floor does not know.
- `POST /schedules/{id}/trigger` enqueues one extra instance of the schedule's event now.
- `POST /schedules/{id}/trigger` answers the event it enqueued, and it answers 404 for a schedule that was never put or was deleted.
- `GET /schedules/{id}` includes as `pending` the unresolved tick of the schedule that is due furthest out, claimed or not, or null when the schedule has none.
- `GET /schedules` lists the latest version of every schedule that is not deleted, and `GET /schedules/{id}` answers 404 for a schedule that was never put or was deleted.

## Ticks

- The tick of a schedule is the event `schedule.<name>.tick`, and only the schedule posts it: one posted to `POST /events` is refused with 403.
- The payload of a tick is the payload of the schedule with `scheduledFor`, the time of the occurrence, added to it, and a `scheduledFor` in the schedule's own payload is replaced.
- Handling a tick enqueues the schedule's next occurrence first, and only then starts the assembly line that declares the tick as its `start.on`.
- The next occurrence is counted from the time the handled tick was scheduled for and not from the time it is handled, so no occurrence is skipped and a floor that was away over several occurrences fires every one it missed, one after the other.
- A tick whose assembly line cannot start is dead-lettered with the refusal as its last error, which costs that one tick, because the next occurrence is already pending.
- A tick that is retried after any other error enqueues nothing twice, because an occurrence is one event by its dedupe key.
- Handling the extra tick of a trigger enqueues no further tick, because the occurrence after it is the cadence tick that is already pending.
- A tick that the loop had already claimed when its schedule was put or deleted is left alone, and it still starts its assembly line once, with the payload it was enqueued with.
- The tick of a schedule that was deleted enqueues no next occurrence.
- The dedupe key of an occurrence is the schedule's alone, so no event that another caller posts holds it.

## Remembering the start

- A run that the tick of a schedule started remembers the name of that schedule, and a run that a service started remembers none.
- A run that another run started is remembered as started the way that run was, so the name of a schedule passes on to every run its runs start.
- A start made with the service token is a service's, even when a station of a scheduled run makes it.
- A start that joins an open run leaves that run as it began.
