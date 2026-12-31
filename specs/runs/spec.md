# Runs

An assembly run is one execution of one assembly line. This spec says how a run starts, how it walks its line and how it settles. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details.

## Starting

- A start begins a run of the line and opens a visit at the line's entry, or at the node the start names, when no open run holds the subject of the start.
- When an open run already holds the subject, a start returns that run and begins no other.
- At most one open run holds a subject.

## Walking

- A visit is open until a report is written on it, and a report on a visit moves the walk to the next node, where the next visit opens.
- An edge back to a node opens that node's visit at the next iteration, and when the edge has been taken as often as its `iteration_max` allows, the run settles as `iteration_max`.
- A node has at most one open visit, outside a fan-out.

## Settling

- A run settles as `success` when the walk arrives at the line's exit.
- A run settles as `failed` when the walk arrives at the line's fail node.
- A run that cannot go on, because the next node cannot be opened, settles as `error`.
- A cancel settles an open run as `cancelled`.
- A run is open or settled with one outcome, never both.

## Reopening

- A start by hand on a settled run reopens it: the run is open again, every visit its settling left open is closed as `cancelled`, and the named node opens at its next iteration.
- A start by hand on a settled run is refused while another open run holds its subject.
