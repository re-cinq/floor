# Runs

An assembly run is one execution of one assembly line. This spec says how a run starts, how it walks its line and opens its visits, how it settles and how it is reopened. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and the website's page [run semantics](../../website/src/content/docs/specs/run-semantics.md) says the same for whoever writes a line. What a start checks is in [starting](../starting/spec.md), the events a happening carries are in [routing](../routing/spec.md), what the routes that read runs and visits answer is in [run-reads](../run-reads/spec.md), and what a station declares and how the bag fills a need are in [station-contract](../station-contract/spec.md).

## Starting

- A start begins a run of the line and opens a visit at the line's entry, or at the node the start names, when no open run holds the subject of the start in the repository of the start.
- When an open run already holds the subject in that repository, a start returns that run and begins no other.
- At most one open run holds a subject in one repository.
- A start of a line whose entry is also its exit opens no visit, and the run settles as `success` at once.
- The subject of a run is the name and the value of the argument its line marks as the subject and does not name the line, so a start of one line returns the open run of another line that holds the same subject in the same repository.
- A subject that is a `git` argument is the same subject however the case of its repository is spelled, so two starts that spell it differently hold one open run. ([validated by joins Re-Cinq/Otto@main and re-cinq/otto@main into one open run keyed in lower case](../../packages/store/src/subject-key-spelling.test.ts#L31), [validated by answers 201 for Re-Cinq/Otto@main, then 200 joining that run for re-cinq/otto@main](../../apps/api/src/routes/start-subject.test.ts#L15))

## Walking

- A visit is open until a report is written on it, and a report on a visit moves the walk along one edge that leaves the node, to the next node, where the next visit opens.
- The edge the walk takes is the one whose `on` equals the reported outcome, and when the node has no such edge, the one whose `on` is `always`.
- An edge back to a node opens that node's visit at the next iteration, and when the edge is needed once more than its `iteration_max` allows, the run settles as `iteration_max` and the walk does not go on to the fail node.
- An edge with `unattended_max` can be taken that many times without a person acting, the count starts again when a visit of a human station reports, and when the edge is needed once more the run settles as `iteration_max`.
- A limit counts every time the walk takes its edge, so an edge that leads forward spends its `iteration_max` like an edge back.
- An edge with no limit that leads back to a node is taken any number of times, and only the 200 visits a run may make with no person acting end such a loop.
- The first visit of a node that the walk reaches by an edge with no limit takes the iteration of the visit before it, so a node first reached after a retry opens at iteration 2, and a visit of a node that was visited before takes the iteration after the highest that node has.

## Visits

- A node has at most one open visit, outside a fan-out.
- The walk opens no visit while another visit of the run is open, outside a fan-out.
- A visit at a marker, which is a node with no station, reports `success` at once.

## Settling

- A run settles as `success` when the walk arrives at the line's exit.
- A run settles as `failed` when the walk arrives at the line's fail node.
- A run settles as `error` when no edge leaves a node for the outcome its visit reported.
- When a node cannot be opened, because a required need is not in the bag or because its station or its agent definition is gone, no visit is recorded and the run settles as `error`.
- A run that has made 200 visits with no person acting opens no further visit and settles as `error`, and a walk whose 200th visit leads to the exit or to the fail node settles by where it arrives. ([validated by $ending when $lastStep](../../packages/assembly-lines/src/transition-ceiling-end.test.ts#L35), [validated by halts a machine loop through a fan-out at its 200th counted visit, not its 199th](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L53))
- A cancel settles an open run as `cancelled`.
- A run is open or settled with one outcome, never both.
- The 200 visits count every visit the run made since a person last acted, the visit of a marker included, and they count the branches of one fan-out, or a pass over an empty list, as one visit. ([validated by launches the join when 198 visits and one fan-out of 3 branches make 199](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L31), [validated by counts an empty pass as 1 visit, halting at maxNodes 2 after the source](../../packages/assembly-lines/src/transition-fanout-ceiling.test.ts#L71))
- A cancel writes no report on the visits it leaves open, and they stay open on the settled run until their worker reports, the sweeper closes them or a start by hand closes them.
- A report on an open visit of a settled run is written on the visit and changes nothing of the run.
- A cancel of a run that has already settled is refused, and the run keeps its outcome.
- A run whose recorded visits are not the node and the iteration its walk expects settles as `error`.

## Reopening

- A start by hand on a settled run reopens it: the run is open again, every visit its settling left open is closed as `cancelled`, and the named node opens at its next iteration.
- A start by hand on a settled run is refused while another open run holds its subject in its repository.
- A start by hand on a settled run whose named node cannot be opened is refused: it records no visit and leaves the run settled, with the visits it had.
- A start by hand starts the count of every edge's `iteration_max` and `unattended_max` again.
- The visit a start by hand opens records who asked for it.
- A start by hand on an open run leaves the open visits of agent and service stations open, and the walk goes on from the named node only when every one of them has reported.
- A visit that was open when another node was started by hand moves the walk along no edge when it reports.
- A start by hand that names a node that ends a run is refused, and the run stays as it was.

## The run routes

- `POST /assembly-runs/{id}/cancel` requires a body with a `reason`, which is kept on the run, and answers the settled run.
- `POST /assembly-runs/{id}/cancel` answers 400 for a run that has already settled and for an id that names no run.
