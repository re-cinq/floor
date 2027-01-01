# Presence

A cluster agent tells the floor that its cluster is there, and the floor answers which clusters are live and which worker last claimed. This spec says how a cluster registers, when it is live, what the floor answers about clusters and claims, and what the floor guarantees when two things happen to one run at once. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, under "Distribution and presence" and "Concurrency".

## Registering

- A cluster that was created has no last-seen time until its agent first registers.
- A cluster agent registers under its cluster id when it starts and every minute after, and each registration sets the last-seen time of its cluster.
- A cluster agent registers with the tags it claims by, which are `kind:agent` unless it is configured with others, and the tag `cluster:<id>`, with its build, which is `dev` when none is set, and with the subsystem version and the model catalog it reads at that moment.
- A registration that fails is tried again on the next tick, and a cluster agent whose registration fails goes on claiming.

## Live clusters

- A cluster is live while it was seen within the last five minutes, and a cluster that was last seen exactly five minutes ago is still live.

## What the floor answers

- `GET /version` lists every live cluster, a paused one too, and it lists no cluster that is offline or was never seen.
- For a live cluster, `GET /version` answers the build its agent registered.
- For a live cluster whose older agent registered with its tags alone, `GET /version` answers null as the build.

## Claims

- Every valid `POST /events/claim` that offers a tag records who last claimed that tag, also when it claims no event, and the claim of a paused cluster and a claim that offers no tag record nothing.
- `GET /workers` answers the service token with the last claim each tag saw, sorted by tag.
- A claim is recorded under `cluster:<id>` when a cluster token makes it, and only for the tags that are left once the floor has cut the claim to the tags of that cluster, and otherwise it is recorded under the `x-worker-id` header or, without one, under the caller's address.
- The last claim of a tag is kept until another claim replaces it, so `GET /workers` goes on listing a tag whose worker is gone.

## Concurrency

- A run has at most one visit for a node and an iteration, and in a fan-out at most one for a node, an iteration and a branch. ([validated by opens the same branch once and a second branch beside it](../../packages/store/src/assembly-run-store-fanout.test.ts#L67), [validated by is idempotent on (run, node, iteration): a redelivered open does not create a second visit](../../packages/store/src/assembly-run-store.test.ts#L266))
- A redelivered start event of a node finds the visit it already opened, and it opens no second visit.
- A visit takes one report: a second report that says the same changes nothing but a worker that the first one left out, and a second report that says something else is refused and its event is dead-lettered. ([validated by queues no station_run.abort when a worker claimed the dispatch only after the first report](../../packages/store/src/repeated-report.test.ts#L21), [validated by leaves another run's agent dispatch claimable when the out of credit pause of minute 0 ended at minute 5](../../packages/store/src/repeated-report.test.ts#L32), [validated by leaves the run's events as they were when the first success report moved it on to retrospective](../../packages/store/src/repeated-report.test.ts#L49), [validated by dead-letters a report of failed for a visit that reported success, and leaves its success](../../apps/api/src/engine/dispatcher.test.ts#L94), [validated by fills in the worker a first report left empty when the same report comes again from ben](../../packages/store/src/visit-report.test.ts#L70), [validated by keeps the first worker and time when the same report comes again with its keys reordered](../../packages/store/src/visit-report.test.ts#L50))
- The entries of a run's journal are numbered one after the other, and a number is never skipped.
