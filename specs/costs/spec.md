# Costs and the run journal

The floor collects the cost of every visit itself and keeps one numbered journal of everything that happens in a run. This spec says how a visit's cost is collected, what a missing cost raises, what `GET /costs` answers and what the journal records. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and [api_sketch](../../docs/api_sketch.md) holds the route.

## Collecting

- Every model call is an `llm_call` record on its visit, written while the visit runs, so a visit that crashes keeps the cost of the calls it made.
- The cost of a visit is the sum of its records and the cost of a run is the sum of its visits' records, worked out by a query when it is asked for and stored nowhere.

## Missing cost

- An agent visit that ends with no `llm_call` record stating a cost raises `internal.cost.missing`, which names the visit and its node.
- A missing cost never fails the visit.
- A report that is replayed raises `internal.cost.missing` once.
- The count of visits with missing cost in `GET /costs` is the same reading as `internal.cost.missing`, so the two never disagree.

## What the costs route answers

- `GET /costs` answers the service token only.
- `GET /costs` requires a filter and a group.
- `GET /costs` returns the cost, the tokens in and out, the visit count, the count of visits with missing cost and the models that had no price.
- A filtered summary sums only the records of the visits its filter picks, so the cost of one run reads no record of another run.

## The run journal

- The journal of a run numbers everything that happens in the run 1, 2, 3, with no gap.
- The journal gets an entry when a visit is opened and when a visit's report is written.
- The journal gets an entry when a worker claims the dispatch of a visit, and when that dispatch is dead-lettered because nobody will work the visit.
- The journal gets an entry when a record is appended to a visit of the run, except a `session` record, which is left out.
- The journal gets an entry when the run settles and when a start by hand reopens it.
- A run that starts is announced and gets no journal entry.
