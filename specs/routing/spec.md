# Routing

Routing is what the store enqueues when something happens to a run, and what an event from outside may do to a run that waits. This spec says which event each happening carries, how a start from outside and a stray start are handled, and how an event answers for a person. How a run walks, settles and is reopened is in [runs](../runs/spec.md). The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Routing: the kernel decides, events carry".

## Events a happening carries

- Opening a visit at a node of agent or service kind enqueues `station_run.dispatch` for that visit in the same transaction.
- A visit at a human node enqueues no dispatch, and the run waits there with that visit open until a person or an event reports on it.
- A report on a visit whose dispatch a worker claimed enqueues `station_run.abort` for that visit, and a report on a visit whose dispatch nobody claimed enqueues none.
- Settling a run enqueues `internal.run.settled`, which carries the outcome, in the same transaction that writes the outcome on the run.
- A cancel, or a fail, enqueues `station_run.abort` for each open visit of the run.
- A cancel drops the run's queued events that no worker has claimed, and a dispatch that a worker holds is not dropped.
- Whatever follows a run is an assembly line that declares `internal.run.settled` as its start event, and the floor has no other hook.

## Starts from outside

- A start event that names no iteration is a start by hand, and on an open run the store first closes every open human visit of that run as `cancelled` and then opens the named node at its next iteration.
- A redelivered start by hand finds the visit it already opened and opens nothing.
- A start that names an iteration, for a node that has a visit of another iteration open, is refused as `VisitAlreadyOpen` and its event is dead-lettered.
- The refusal `VisitAlreadyOpen` does not fail the run: the run keeps its open visit and goes on when that visit reports.
- A start that names an iteration is refused on a finished run.

## Answering for a person

- A human node may declare an event that answers for a person, and when that event arrives for the run the store writes the declared outcome as the report on the node's open visit.
- An event that acts on a run names it by its run id, or by a subject and its repo, which find the open run that holds that subject.
- An event whose subject finds no open run is acked and changes nothing.
- An event whose run id finds no run is dead-lettered.
