# Runs

An assembly run is one execution of one assembly line. This spec says how a run starts, how it walks its line and opens its visits, how it settles and how it is reopened. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and the website's page [run semantics](../../website/src/content/docs/specs/run-semantics.md) says the same for whoever writes a line. What a start checks is in [starting](../starting/spec.md), the events a happening carries are in [routing](../routing/spec.md), and what a station declares and how the bag fills a need are in [station-contract](../station-contract/spec.md).

## Starting

- A start begins a run of the line and opens a visit at the line's entry, or at the node the start names, when no open run holds the subject of the start in the repository of the start.
- When an open run already holds the subject in that repository, a start returns that run and begins no other.
- At most one open run holds a subject in one repository.

## Walking

- A visit is open until a report is written on it, and a report on a visit moves the walk along one edge that leaves the node, to the next node, where the next visit opens.
- The edge the walk takes is the one whose `on` equals the reported outcome, and when the node has no such edge, the one whose `on` is `always`.
- An edge back to a node opens that node's visit at the next iteration, and when the edge is needed once more than its `iteration_max` allows, the run settles as `iteration_max` and the walk does not go on to the fail node.
- An edge with `unattended_max` can be taken that many times without a person acting, the count starts again when a visit of a human station reports, and when the edge is needed once more the run settles as `iteration_max`.

## Visits

- A node has at most one open visit, outside a fan-out.
- The walk opens no visit while another visit of the run is open, outside a fan-out.
- A visit at a marker, which is a node with no station, reports `success` at once.

## Settling

- A run settles as `success` when the walk arrives at the line's exit.
- A run settles as `failed` when the walk arrives at the line's fail node.
- A run settles as `error` when no edge leaves a node for the outcome its visit reported.
- When a node cannot be opened, because a required need is not in the bag or because its station or its agent definition is gone, no visit is recorded and the run settles as `error`.
- A run that makes 200 visits with no person acting settles as `error`.
- A cancel settles an open run as `cancelled`.
- A run is open or settled with one outcome, never both.

## Reopening

- A start by hand on a settled run reopens it: the run is open again, every visit its settling left open is closed as `cancelled`, and the named node opens at its next iteration.
- A start by hand on a settled run is refused while another open run holds its subject in its repository.
- A start by hand on a settled run whose named node cannot be opened records no visit.
- A start by hand starts the count of every edge's `iteration_max` and `unattended_max` again.
- The visit a start by hand opens records who asked for it.
