# Routing

Routing is what the store enqueues when something happens to a run, and what an event from outside may do to a run that waits. This spec says which event each happening carries, how a start from outside and a stray start are handled, how an event answers for a person, what a stop of a run leaves in the queue and who may claim an abort. How a run walks, settles and is reopened is in [runs](../runs/spec.md), how a dispatch is claimed and what a worker does with an abort it claims is in [dispatch](../dispatch/spec.md), and how the queue handles an event is in [events](../events/spec.md). The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Routing: the kernel decides, events carry", and the website's pages [run semantics](../../website/src/content/docs/specs/run-semantics.md) and [events](../../website/src/content/docs/concepts/events.md) say the same for whoever writes a line.

## Events a happening carries

- Opening a visit at a node of agent or service kind enqueues `station_run.dispatch` for that visit in the same transaction.
- A visit at a human node enqueues no dispatch, and the run waits there with that visit open until a person or an event reports on it.
- A report on a visit whose dispatch a worker claimed enqueues `station_run.abort` for that visit, and a report on a visit whose dispatch nobody claimed enqueues none.
- Settling a run enqueues `internal.run.settled`, which carries the outcome, in the same transaction that writes the outcome on the run.
- A cancel, or a fail, enqueues `station_run.abort` for each open visit of the run, whether or not a worker claimed its dispatch, and the open visit of a human node gets one too.
- A cancel, or a fail, drops the run's dispatches and node starts that nobody has claimed, and a dispatch that a worker holds is not dropped.
- Starting a run enqueues `internal.run.started` in the same transaction that writes the run.
- A start by hand that reopens a finished run enqueues `internal.run.reopened` in the same transaction.
- Whatever follows a run is an assembly line that declares `internal.run.settled` as its start event, and the floor has no other hook.
- An assembly line that starts on `internal.run.settled` and names an outcome in its start `when` starts only for a run that settled with that outcome.
- The internal run events say whose run it was with the run's id, line, repo and subject, and they carry the run's `value` start items as `args` and never its file or repository items.

## Starts from outside

- The walk never opens a visit directly: it posts the start event of the next node, which is `node.<id>.start` by default, and the handler of that event opens the visit.
- A start event that names no iteration is a start by hand, and on an open run whose named node has no open visit the store first closes every open human visit of that run as `cancelled` and then opens the named node at its next iteration.
- A redelivered start by hand finds the visit it already opened and opens nothing while that visit is open, and once that visit has reported it is one more start by hand, which opens the node at its next iteration.
- A start that names an iteration, for a node that has a visit of another iteration open, is refused as `VisitAlreadyOpen` and its event is dead-lettered.
- The refusal `VisitAlreadyOpen` does not fail the run: the run keeps its open visit and goes on when that visit reports.
- A start that names an iteration is refused on a finished run.
- A start by hand that names a node whose visit is open returns that visit, closes nothing and opens nothing, whatever the kind of the node.
- A start by hand that the store refuses, because the named node cannot be opened, changes nothing on an open run: its event is dead-lettered, and the run stays open with the visits it had.
- A visit that a start by hand closes as `cancelled` gets no `station_run.abort`.
- A start by hand records who asked for it, which is the `requestedBy` of its payload, or the name of its event when the payload names nobody.

## Answering for a person

- A human node may declare an event that answers for a person, and when that event arrives for the run the store writes the declared outcome as the report on the node's open visit.
- An event that acts on a run names it by its run id, or by a subject and its repo, which find the open run that holds that subject.
- An event that names a subject and no repo finds the open run that holds that subject among the runs that have no repo.
- A report from an event that finds no open visit at its node changes nothing.
- An event whose subject finds no open run changes no run, and it is acked once every assembly line that declares it has had its turn to start.
- An event whose run id finds no run is dead-lettered.
- An event whose payload holds a `runId` that is not a UUID, a `subjectKey` that is not text, or an `iteration` or a `branch` that is not a whole number is dead-lettered with a reason that begins `run event:`, and it starts no assembly line.
- An event that names a run and is the start event of none of its nodes answers the nodes of that run that wait on it, and it then also starts every assembly line that declares it.
- An event that is the start event of a node in the run it names starts no assembly line.
- An `internal.*` event is never read as an event about the run it names: it starts no node of that run and answers no visit of it.
- An event that answers for a person reports one open visit of each node it answers, so on a human node that is the body of a fan-out one event closes one branch and the other branches keep waiting.
- The visit an event answers records `event:<name>` as its worker, and the event keeps the ids of the visits it answered under `answeredVisitIds`.

## What a stop leaves in the queue

- A cancel, or a fail, leaves in the queue what tells of the run and is no work of it: a report that is queued, the abort that is queued for a visit that has reported, and the run's own `internal.*` events. ([validated by keeps queued reports, aborts of reported visits, and internal events while dropping waiting work and leaving claimed events on cancel](../../packages/store/src/run-stop-queue.acceptance.test.ts#L42), [validated by keeps queued reports, aborts of reported visits, and internal events while dropping waiting work and leaving claimed events on fail](../../packages/store/src/run-stop-queue.acceptance.test.ts#L48))
- A fail is the store ending a run as `error` because a node cannot be opened, and it drops and enqueues what a cancel does. ([validated by fails the run when its node can never open](../../apps/api/src/engine/dispatcher.test.ts#L54), [validated by fails the run with no agent definition "ghost" when its agent station names one never put](../../apps/api/src/engine/dispatcher.test.ts#L63), [validated by ends the run as error when a node cannot be opened, dropping waiting work, enqueuing aborts and settling, and keeping reports, aborts of reported visits and internal events](../../apps/api/src/engine/dispatcher-fail.test.ts#L36), [validated by leaves the same queue entries on a cancel as on a node that cannot be opened](../../apps/api/src/engine/dispatcher-fail.test.ts#L46), [validated by keeps queued reports, aborts of reported visits, and internal events while dropping waiting work and leaving claimed events on fail](../../packages/store/src/run-stop-queue.acceptance.test.ts#L48))

## What an abort does

- A `station_run.abort` carries the tags of the visit's dispatch, so any worker that offers those tags may claim it, and the abort of a human visit carries no tag.
