# Sweep

The floor acts by itself when nobody reports. This spec says what deadline a visit is given, what the sweeper does with a visit past its deadline and with a dispatch nobody claimed, what a cluster agent does with an agent that ended without a report, what the loop reaps and when, and how a replica says whether it runs the loop. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [decisions](../../docs/decisions.md) records why, and the website's pages [run semantics](../../website/src/content/docs/specs/run-semantics.md) and [metrics](../../website/src/content/docs/reference/metrics.md) say the same for whoever writes a line or reads the numbers. That a visit gets a deadline at all is in [station-contract](../station-contract/spec.md), the queue and its claims are in [dispatch](../dispatch/spec.md), and the loop's lease and the retention of events are in [events](../events/spec.md).

## Deadlines

- The deadline of a visit is the moment it opened plus its queue wait plus its timeout.
- The deadline of an agent visit is 30 minutes of waiting to be claimed plus the `timeout_minutes` of its agent definition, and the deadline of a service visit is 60 minutes.
- When the subsystem restarts the agent of a visit on its fallback model, the deadline of the visit moves to that moment plus the agent's timeout.
- `GET /station-runs/{id}` answers the visit with its deadline, which is null for a visit of a human station.

## The sweeper

- The floor reports a visit past its deadline `failed` with the error `timeout`.
- The sweeper writes that report, and the report on a dispatch past its queue wait, through the store's report, so the walk takes the edge that leaves the node on `failed`.
- The sweeper never fails a visit of a human station, which has no deadline to pass.

## An agent that ended without a report

- A cluster agent lists its Agents once a minute and posts a failed end to the sink of each visit whose Agent has been finished for two minutes with no report.
- The cluster agent never posts a success for an Agent that ended without a report.
- The cluster agent posts as the visit, with the token its own dispatch wrote, and a visit it holds no token for gets no report from it.
- `POST /station-runs/{id}/sink` answers 409 for a visit that has already reported.

## Reaping

- The loop reaps once an hour, on the instance that holds the lease, and deletes the events past their retention in the same pass.
- A blob is reaped when nothing names it and it is more than a day old, and no other blob is reaped.
- A file that an assembly line seeds into its runs is named by the assembly line and is kept.
- A blob that a visit still running has uploaded is named by nothing until the visit reports, and it is not reaped meanwhile, because a day is longer than any visit lasts.

## The replica that runs the loop

- `GET /readyz` answers that the replica can reach the database, so a replica that does not run the loop is ready and answers requests like the one that does.
- `GET /version` says whether the instance that answers runs the loop.
- `GET /metrics` gives `floor_loop_holds_lease` as 1 on the replica that runs the loop and as 0 on any other.
- `GET /metrics` gives `floor_visits_overdue` as the number of open visits past their deadline.
