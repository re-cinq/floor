# Routing

Routing is what the store enqueues when something happens to a run, and what an event from outside may do to a run that waits. This spec says which event each happening carries, how a start from outside and a stray start are handled, and how an event answers for a person. How a run walks, settles and is reopened is in [runs](../runs/spec.md), how a dispatch is claimed is in [dispatch](../dispatch/spec.md), and how the queue handles an event is in [events](../events/spec.md). The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Routing: the kernel decides, events carry", and the website's pages [run semantics](../../website/src/content/docs/specs/run-semantics.md) and [events](../../website/src/content/docs/concepts/events.md) say the same for whoever writes a line.

## Events a happening carries

- Opening a visit at a node of agent or service kind enqueues `station_run.dispatch` for that visit in the same transaction.
- A visit at a human node enqueues no dispatch, and the run waits there with that visit open until a person or an event reports on it.
- A report on a visit whose dispatch a worker claimed enqueues `station_run.abort` for that visit, and a report on a visit whose dispatch nobody claimed enqueues none.
- Settling a run enqueues `internal.run.settled`, which carries the outcome, in the same transaction that writes the outcome on the run.
- A cancel, or a fail, enqueues `station_run.abort` for each open visit of the run.
- A cancel drops the run's queued events that no worker has claimed, and a dispatch that a worker holds is not dropped.
- Starting a run enqueues `internal.run.started` in the same transaction that writes the run.
- A start by hand that reopens a finished run enqueues `internal.run.reopened` in the same transaction.
- Whatever follows a run is an assembly line that declares `internal.run.settled` as its start event, and the floor has no other hook.
- An assembly line that starts on `internal.run.settled` and names an outcome in its start `when` starts only for a run that settled with that outcome.
- The internal run events say whose run it was with the run's id, line, repo and subject, and they carry the run's `value` start items as `args` and never its file or repository items.

## Starts from outside

- The walk never opens a visit directly: it posts the start event of the next node, which is `node.<id>.start` by default, and the handler of that event opens the visit.
- A start event that names no iteration is a start by hand, and on an open run the store first closes every open human visit of that run as `cancelled` and then opens the named node at its next iteration.
- A redelivered start by hand finds the visit it already opened and opens nothing.
- A start that names an iteration, for a node that has a visit of another iteration open, is refused as `VisitAlreadyOpen` and its event is dead-lettered.
- The refusal `VisitAlreadyOpen` does not fail the run: the run keeps its open visit and goes on when that visit reports.
- A start that names an iteration is refused on a finished run.

## Answering for a person

- A human node may declare an event that answers for a person, and when that event arrives for the run the store writes the declared outcome as the report on the node's open visit.
- An event that acts on a run names it by its run id, or by a subject and its repo, which find the open run that holds that subject.
- An event that names a subject and no repo finds the open run that holds that subject among the runs that have no repo.
- A report from an event that finds no open visit at its node changes nothing.
- An event whose subject finds no open run is acked and changes nothing.
- An event whose run id finds no run is dead-lettered.
