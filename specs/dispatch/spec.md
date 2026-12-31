# Dispatch

Every worker pulls its work from the floor. This spec says which tags a visit's dispatch carries, how a worker claims, acks and fails it, what a cluster agent and a service do with a claim, when an agent visit is held back or refused before any worker sees it, and how the outcome of an agent visit is read from its result. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Dispatch: every worker pulls", and [api_sketch](../../docs/api_sketch.md) lists the routes. That a visit's opening enqueues its dispatch, and what a cancel drops, is in [routing](../routing/spec.md), and how the floor's own loop handles an event is in [events](../events/spec.md).

## The queue

- The dispatch of an agent visit is tagged `kind:agent` plus the tags of its agent definition, and the dispatch of a service visit is tagged `station:<name>`.

## Claiming

- `POST /events/claim` returns the dispatches whose tags the caller offers, and a caller is given a dispatch only when it offers every tag the dispatch carries.
- A dispatch that a worker holds is not returned to another claim, so no dispatch is held by two workers at once.
- A dispatch whose worker died is claimed again by another worker once its claim is more than five minutes old.
- `POST /events/{id}/ack` ends the work on a dispatch: an acked dispatch is never returned by a claim again.
- `POST /events/{id}/fail` puts the dispatch back on the queue, to be tried again after a backoff, and dead-letters it at once when the failure is permanent.
- A launch that fails is failed back to the queue and counted as an attempt, and after 8 attempts the dispatch is dead and nobody will work the visit.
- A worker that holds the dispatch of a visit that is already reported, or whose run has ended, is refused the brief, launches nothing and acks the dispatch.
- A cluster agent that is told to stop finishes the dispatches it holds and claims nothing more.

## The kinds of worker

- A cluster agent that claims the dispatch of an agent visit creates one `Agent` resource for that visit.
- A service claims the dispatches tagged with its station and runs its handler on the brief.
- A service handler that throws has failed its visit, which is reported `failed` with what was thrown.
- A service that cannot reach the floor has failed nothing: it hands the dispatch back to the queue.

## The model check before dispatch

- When an agent visit opens, the floor judges its model against the catalogs of the live clusters whose tags cover the tags of the dispatch, and when every such cluster answers no, the visit fails at once and no `Agent` is created.
- A visit whose model some such cluster lists, or cannot verify, is dispatched as before, and so is a visit when no cluster has a catalog.
- An agent that names a fallback model is refused only when every such cluster answers no for the fallback too.

## A provider out of credit

- When an agent visit reports an error that says the model provider is out of credit, the floor holds every agent dispatch still on the queue back for five minutes.
- That hold leaves alone a dispatch a worker has already claimed, and the dispatch of a service station.

## The outcome of an agent visit

- The outcome is read from the text of the agent's result: a `LORE_NODE_RESULT:` marker is read first, then a `REVIEW_RESULT:` marker, and with neither the outcome is `success`.
- A marker that is there and cannot be read makes the outcome `failed`.
- A station with `result_required: true` takes no `success` from silence: an agent that printed neither marker is reported `failed`.
