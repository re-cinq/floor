# Records

A record is something appended to a visit while it runs: a log line, a turn of the agent's conversation or a model call with its cost. This spec says what the route that writes records takes and refuses, and what the route that reads them answers. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details of the store, and the website's page [HTTP API](../../website/src/content/docs/specs/http-api.md) lists the two routes. How the sink turns the events of a pod into records is in [agent-pods](../agent-pods/spec.md), what a model call costs is in [costs](../costs/spec.md), and the shape of a refusal is in [errors](../errors/spec.md).

## Writing

- `POST /station-runs/{id}/records` takes one or more records, each with a kind of `log`, `turn` or `llm_call`, a body and the time it occurred, and answers 201 with the stored records.
- The records of a visit are numbered one after the other for each kind.
- A record of kind `produced`, `session` or `fallback` is the sink's own to write, and `POST /station-runs/{id}/records` refuses one with 400.
- The body of a record is at most 64 KiB as JSON.
- A batch that holds one malformed record or one body over 64 KiB is refused whole with 400, and none of its records is written.
- A record whose body has a `storedRef` is the sink's own to write, and `POST /station-runs/{id}/records` refuses its whole batch with 400. ([validated by answers 400 to a batch whose %s record has a storedRef in its body, and writes none of it](../../apps/api/src/routes/station-runs.test.ts#L94))
- A visit that has reported takes no further record.
- A record for an id that names no visit is written, and it belongs to no run.

## Reading

- `GET /station-runs/{id}/records` requires `kind`, which is `log`, `turn`, `llm_call` or `fallback`, and answers 400 without it and for any other kind.
- `GET /station-runs/{id}/records` answers 50 records a page unless `limit` says otherwise and never more than 200, reads on from the number given as `since`, and answers a `nextCursor` only when the page is full. ([validated by answers 50 records by default, pages with a valid limit, caps limit at 200, and answers null nextCursor on a partial page](../../apps/api/src/routes/station-runs-limit.acceptance.test.ts#L50))
- `GET /station-runs/{id}/records` answers an empty list, and not 404, for an id that names no visit.
- A `limit` that is not a whole number above 0 is refused with 400 or read as the default, and `GET /station-runs/{id}/records` never answers 500 for it. ([validated by answers 400 and never 500 when limit is %j](../../apps/api/src/routes/station-runs-limit.acceptance.test.ts#L41))
