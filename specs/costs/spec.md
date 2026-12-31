# Costs and the run journal

The floor collects the cost of every visit itself and keeps one numbered journal of everything that happens in a run. This spec says how a visit's cost is collected and priced, what a missing cost raises, what the routes answer about cost and what the journal records. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) holds the route, and the website's page [agent definition](../../website/src/content/docs/concepts/agent-definition.md) says where prices are stated. That a route is the service token's alone is in [security](../security/spec.md), and that the numbers of a journal are never skipped is in [presence](../presence/spec.md).

## Collecting

- Every model call is an `llm_call` record on its visit, written while the visit runs, so a visit that crashes keeps the cost of the calls it made.
- Cost rows are never dropped: a batch of records that is oversized or partly malformed still has its `llm_call` rows written.
- The cost of a visit is the sum of its records and the cost of a run is the sum of its visits' records, worked out by a query when it is asked for and stored nowhere.

## Pricing

- An agent that says what a model call cost is believed.
- An agent that ends with tokens and no price is priced from the `prices` of its agent definition, because the floor holds no price of its own.
- Each model an agent calls is priced at its own rate, from its own entry in `prices`.
- A visit is priced when it ends, at what its agent definition stated then, and a price that changes later changes no visit already run.
- A model with no price is named as `unpriced` on the visit and in every sum of `GET /costs` it is part of, and its part is left out of the cost.

## Missing cost

- An agent visit that ends with no `llm_call` record stating a cost raises `internal.cost.missing`, which names the visit and its node.
- A missing cost never fails the visit.
- A report that is replayed raises `internal.cost.missing` once.
- The count of visits with missing cost in `GET /costs` is the same reading as `internal.cost.missing`, so the two never disagree.

## What the routes answer

- `GET /costs` requires a filter and a group.
- `GET /costs` returns the cost, the tokens in and out, the visit count, the count of visits with missing cost and the models that had no price.
- A filtered summary sums only the records of the visits its filter picks, so the cost of one run reads no record of another run.
- `GET /assembly-runs/{id}` answers the run with its cost, and `GET /station-runs/{id}` answers the visit with its cost.

## The run journal

- A run has one journal, which holds everything that happens in the run in one order, each entry under a number of its own.
- The journal gets an entry when a visit is opened and when a visit's report is written.
- The journal gets an entry when a worker claims the dispatch of a visit, and when that dispatch is dead-lettered because nobody will work the visit.
- The journal gets an entry when a record is appended to a visit of the run, except a `session` record, which is left out.
- The journal gets an entry when the run settles and when a start by hand reopens it.
- A run that starts is announced and gets no journal entry.
- A run from before the journal has none, and it stays readable by `GET /station-runs` and `GET /station-runs/{id}/records`.
