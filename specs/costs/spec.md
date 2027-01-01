# Costs and the run journal

The floor collects the cost of every visit itself and keeps one numbered journal of everything that happens in a run. This spec says how a visit's cost is collected and priced, what a missing cost raises, what the routes answer about cost and what the journal records. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, [api_sketch](../../docs/api_sketch.md) holds the route, and the website's page [agent definition](../../website/src/content/docs/concepts/agent-definition.md) says where prices are stated. That a route is the service token's alone is in [security](../security/spec.md), and that the numbers of a journal are never skipped is in [presence](../presence/spec.md).

## Collecting

- Every model call is an `llm_call` record on its visit, written while the visit runs, so a visit that crashes keeps the cost of the calls it made.
- Cost rows are never dropped: a batch of records that is oversized or partly malformed still has its `llm_call` rows written. ([validated by writes the llm_call of 1.5 USD sent beside $refusal](../../apps/api/src/routes/station-runs-refused.test.ts#L23), [validated by writes the llm_calls of $1 then $2 in their order around a log of an unknown kind](../../apps/api/src/routes/station-runs-refused.test.ts#L31), [validated by writes the llm_call costing $1.5 of a batch refused for an oversized log](../../packages/store/src/records.test.ts#L92))
- The cost of a visit is the sum of its records and the cost of a run is the sum of its visits' records, worked out by a query when it is asked for and stored nowhere.
- A model call that the handler of a station notes is written as an `llm_call` record on its visit, with the token of that visit.

## Pricing

- An agent that says what a model call cost is believed.
- An agent that ends with tokens and no price is priced from the `prices` of its agent definition, because the floor holds no price of its own.
- Each model an agent calls is priced at its own rate, from its own entry in `prices`.
- A visit is priced when it ends, at the prices of the agent definition it opened with, and a price that changes later changes no visit already opened.
- A model with no price is named as `unpriced` on the visit and in every sum of `GET /costs` it is part of, and its part is left out of the cost.
- An agent that counts tokens and names no model is counted for the model its agent definition names.
- A result that arrives after a `fallback` record and names no model is priced as the fallback model's.
- Tokens that were read from the cache or written to it are priced as any other input unless the agent definition states a cache price.
- A visit whose agent stated its cost carries no `unpriced` and no cost by model from the floor.

## Missing cost

- An agent visit that ends with no `llm_call` record stating a cost, also one that called no model at all, raises `internal.cost.missing`, which names the visit, its node, its run and the assembly line of that run. ([validated by carries the open code-review run, its pr_url arg and the review visit in the event](../../packages/store/src/assembly-run-store-report.test.ts#L364))
- A missing cost never fails the visit.
- A report that is replayed raises `internal.cost.missing` once.
- The count of visits with missing cost in `GET /costs` is the same reading as `internal.cost.missing`, so the two never disagree. ([validated by raises internal.cost.missing for the review visit with no llm_call record, and GET /costs counts that one](../../packages/store/src/missing-cost-by-hand.test.ts#L32), [validated by raises nothing when the closed visit's llm_call states 0.0125 USD](../../packages/store/src/missing-cost-by-hand.test.ts#L74))
- An `llm_call` record that states a cost of 0 states a cost, so its visit raises no `internal.cost.missing`.

## What the routes answer

- `GET /costs` requires at least one filter and a group, and it answers 400 without either.
- The filters of `GET /costs` are `run`, `repo`, `line`, `station`, `since` and `until`, and its groups are `day`, `line`, `station`, `model`, `run` and `billing_mode`.
- `GET /costs` answers 400 for a `run` that is not a uuid.
- A `since` or an `until` that is not a date is read as not given.
- The `repo` filter is matched with its case folded.
- `since` and `until` are compared with the time a visit opened, and `since` is inclusive while `until` is exclusive.
- `GET /costs` returns the cost, the tokens in and out, the visit count, the count of visits with missing cost and the models that had no price.
- The tokens in of a sum count what the model read from its cache and what it wrote to its cache, beside its input tokens.
- A cost sum is rounded to a millionth of a dollar.
- The visit count of a sum counts every visit the filter picks, also the visits of service stations, of human stations and of markers.
- Grouped by `model`, a visit is counted under each model its records name, a record that names no model counts under the model of the visit's agent settings, and a visit of a node with no agent counts under a null key.
- A record that states a cost and names models that state none is counted whole at the record's cost, and a record whose models state costs is counted model by model at those costs.
- Grouped by `billing_mode`, a visit counts as `subscription` when the first init turn of its agent says `apiKeySource: none`, as `api_key` when it says anything else, and as `unknown` when it says nothing.
- Grouped by `day`, a visit counts on the day it opened.
- A filtered summary sums only the records of the visits its filter picks, so the cost of one run reads no record of another run.
- A visit is counted once in every sum, whatever other station has the same content as its station. ([validated by counts the 1 USD visit and its 100 and 20 tokens once, grouped by %s](../../packages/store/src/costs-twin-stations.test.ts#L57), [validated by answers 1 USD and 100 and 20 tokens as the cost of the run](../../packages/store/src/costs-twin-stations.test.ts#L63), [validated by files the visit under %s, the station its line names for the node](../../packages/store/src/costs-twin-stations.test.ts#L69))
- `GET /assembly-runs/{id}` answers the run with its cost, which is null when its visits counted no cost, no tokens and no unpriced model, and `GET /station-runs/{id}` answers the visit with the sum of what all its `llm_call` records state, without what the agent said. ([validated by answers costUsd 0.3 and durationMs 10000 for a visit with calls of 0.1 and 0.2](../../apps/api/src/routes/station-runs.test.ts#L222))

## The run journal

- A run has one journal, which holds everything that happens in the run in one order, each entry under a number of its own.
- The journal gets an entry when a visit is opened and when a visit's report is written.
- The journal gets an entry each time a worker claims the dispatch of a visit, so a dispatch that is claimed again after it was failed back is journalled again, and it gets an entry when that dispatch is dead-lettered because nobody will work the visit.
- The journal gets an entry when a record is appended to a visit of the run, except a `session` record, which is left out.
- The journal gets an entry when the run settles and when a start by hand reopens it.
- A run that starts is announced and gets no journal entry.
- A run that settled before the floor kept a journal has none, a run that was open then has the entries made since, and both stay readable by `GET /station-runs` and `GET /station-runs/{id}/records`.
- A record of a visit that nobody opened is kept and gets no journal entry.
