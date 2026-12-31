# Human steps

A human station is a station of kind `human`: a person does its work, and no worker does. This spec says how the visit of a human station is completed, by a person or by an event that answers for one, what a start by hand does while a run waits at such a visit, and what a person's action starts counting again. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) traces a run that waits for people in the section "Two runs, traced", and the website's cookbook page [human approval](../../website/src/content/docs/cookbook/human-approval.md) shows an approval. How a run walks and settles is in [runs](../runs/spec.md), the events a human node declares and the start by hand are introduced in [routing](../routing/spec.md), that a human visit is not dispatched is in [dispatch](../dispatch/spec.md), and that it gets no deadline is in [station-contract](../station-contract/spec.md).

## Waiting for a person

- A visit of a human station is reported by a person, or by an event its node names in `reports`, and the floor itself never reports it `failed` for waiting.
- A person completes a visit of a human station through a page that whoever runs the station built, which posts a report on that visit with the outcome the person chose.
- A cancel of the run leaves the open visit of a human station open, since nothing reports it and it has no deadline, and only a start by hand closes a visit of a human station as `cancelled`.

## An event that answers

- An entry of a node's `reports` may carry a `when`, and an event whose name is the entry's `on` reports the entry's `outcome` for the visit waiting at the node only when its payload matches that `when`.
- A report from an event needs a visit that is open at the node, and with none nothing happens.
- A `when` compares each field it names with the top-level field of the payload as text, so `true` matches `"true"` and `1` matches `"1"`, and a field that the payload lacks does not match.
- Of several entries of a node's `reports` that one event satisfies, the entry listed first gives the outcome.
- Each node answers to the events of its own `reports`, so when two nodes use one human station an event that one node names does not report on a visit that waits at the other.

## A start by hand while a run waits

- When a person starts another node by hand while a run waits at a human node, the walk goes on from the node the person named and takes no edge that leaves the human node whose visit was closed.
- When the node a person started by hand reports and its edge leads back to the human node, that node opens at its next iteration.
- A start by hand that names a node whose visit is already open returns that visit and opens nothing, so a human visit that is open at the named node stays open.

## Counting from a person's action

- The count of the visits a run made with no person acting starts again when a visit of a human station reports, and when a node is started by hand.
- A report on a visit of a human station does not start the count of an edge's `iteration_max` again, which starts again only when a node is started by hand.

## An approval

- In an approval, one event name answers a human node with two entries of `reports`: the event whose payload says approved reports the outcome whose edge leads to the line's exit, and the event whose payload says rejected reports the outcome whose edge leads to the fail node, where the run settles as `failed`.
