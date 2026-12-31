# Dispatch

Every worker pulls its work from the floor. This spec says how a visit's dispatch is queued with tags, how a worker claims, acks and fails it, what each kind of worker does with a claim, and how the outcome of an agent visit is read from its result. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Dispatch: every worker pulls", and [api_sketch](../../docs/api_sketch.md) lists the routes.

## The queue

- Opening a visit of an agent or service station puts one dispatch for that visit on the queue, tagged `kind:agent` plus the agent definition's tags for an agent station and `station:<name>` for a service station.
- A visit of a human station is not dispatched, and the floor serves no page for it: whoever maintains the station shows the brief.
- A dispatch nobody claims within `queue_wait`, 30 minutes by default, makes the floor report the visit `failed` with the error `unclaimed`, naming the tags no worker offers.

## Claiming

- `POST /events/claim` returns the dispatches whose tags the caller offers, and a caller is given a dispatch only when it offers every tag the dispatch carries.
- A dispatch that a worker holds is not returned to another claim, so no dispatch is held by two workers at once.
- `POST /events/{id}/ack` ends the work on a dispatch: an acked dispatch is never returned by a claim again.
- `POST /events/{id}/fail` puts the dispatch back on the queue, to be tried again after a backoff, and dead-letters it at once when the failure is permanent.
- A launch that fails is failed back to the queue and counted as an attempt, and after 8 attempts the dispatch is dead and nobody will work the visit.
- A worker that holds the dispatch of a visit that is already reported, or whose run has ended, is refused the brief, launches nothing and acks the dispatch.

## The kinds of worker

- A cluster agent that claims the dispatch of an agent visit creates one `Agent` resource for that visit.
- A service claims the dispatches tagged with its station and runs its handler on the brief.

## The outcome of an agent visit

- The event that ends an agent's work becomes the report on its visit once, however often it is posted.
- The outcome is read from the text of the agent's result: a `LORE_NODE_RESULT:` marker is read first, then a `REVIEW_RESULT:` marker, and with neither the outcome is `success`.
- A marker that is there and cannot be read makes the outcome `failed`.
- A station with `result_required: true` takes no `success` from silence: an agent that printed neither marker is reported `failed`.
- A pod killed from outside posts nothing, and its visit fails at its deadline.
