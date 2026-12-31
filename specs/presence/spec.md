# Presence

A cluster agent tells the floor that its cluster is there, and the floor answers which clusters are live and which worker last claimed. This spec says how a cluster registers, when it is live, what the floor answers about clusters and claims, and what the floor guarantees when two things happen to one run at once. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, under "Distribution and presence" and "Concurrency".

## Registering

- A cluster that was created has no last-seen time until its agent first registers.
- A cluster agent registers under its cluster id when it starts and every minute after, and each registration sets the last-seen time of its cluster.

## Live clusters

- A cluster is live while it was seen within the last five minutes.

## What the floor answers

- `GET /version` lists every live cluster, and it lists no cluster that is offline or was never seen.
- For a live cluster, `GET /version` answers the build its agent registered.
- For a live cluster whose older agent registered with its tags alone, `GET /version` answers null as the build.
- Every valid `POST /events/claim` records who last claimed its tag, and a claim that claims nothing is recorded too.
- `GET /workers` answers the service token with the last claim each tag saw.

## Concurrency

- A run has at most one visit for a node and an iteration.
- A redelivered start event of a node finds the visit it already opened, and it opens no second visit.
- A visit takes one report, and a report on a visit that already has one writes nothing.
- Of several branches of a run that report together, the last to commit sees them all, and the join is launched once.
- The entries of a run's journal are numbered one after the other, and a number is never skipped.
