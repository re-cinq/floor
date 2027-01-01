# Records

A record is something appended to a visit while it runs: a log line, a turn of the agent's conversation or a model call with its cost. This spec says what the route that writes records takes and refuses, and what the route that reads them answers. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details of the store, and the website's page [HTTP API](../../website/src/content/docs/specs/http-api.md) lists the two routes. How the sink turns the events of a pod into records is in [agent-pods](../agent-pods/spec.md), what a model call costs is in [costs](../costs/spec.md), and the shape of a refusal is in [errors](../errors/spec.md).

## Writing

- `POST /station-runs/{id}/records` takes one or more records, each with a kind of `log`, `turn` or `llm_call`, a body and the time it occurred, and answers 201 with the stored records.
- The records of a visit are numbered one after the other for each kind.
- A record of kind `produced`, `session` or `fallback` is the sink's own to write, and `POST /station-runs/{id}/records` refuses one with 400.
- The body of a record is at most 64 KiB as JSON.
- A batch that holds a malformed record or a body over 64 KiB is refused with 400, which names each refused record by its place, and of such a batch only the sound `llm_call` records are written. ([validated by answers 400 saying 1 llm_call record was written beside $refusal](../../apps/api/src/routes/station-runs-refused.test.ts#L42), [validated by names records.0 and records.2 when the first is over 64 KiB and the third has an unknown kind](../../apps/api/src/routes/station-runs-refused.test.ts#L62), [validated by writes no log of a batch of a sound log and a record of an unknown kind](../../apps/api/src/routes/station-runs-refused.test.ts#L70))
- A record whose body has a `storedRef` is the sink's own to write, and `POST /station-runs/{id}/records` refuses its batch with 400 like one with a malformed record. ([validated by answers 400 to a batch whose %s record has a storedRef in its body, and writes none of it](../../apps/api/src/routes/station-runs.test.ts#L94))
- A visit that has reported still takes records, so a cost that arrives late is counted, and its report stays as it is. ([validated by answers 201 to a $2 llm_call, adds it to the run's cost of $1 and leaves the outcome as reported](../../apps/api/src/routes/station-runs-refused.test.ts#L102))
- A record for a UUID that names no visit is written, and it belongs to no run.

## Reading

- `GET /station-runs/{id}/records` requires `kind`, which is `log`, `turn`, `llm_call` or `fallback`, and answers 400 without it and for any other kind.
- `GET /station-runs/{id}/records` answers 50 records a page unless `limit` says otherwise and never more than 200, reads on from the number given as `since`, and answers a `nextCursor` only when the page is full.
- `GET /station-runs/{id}/records` answers an empty list, and not 404, for an id that names no visit. ([validated by answers 200 with an empty items list and null nextCursor for a non-UUID id and an absent UUID, while listing a real visit's records](../../apps/api/src/routes/station-runs-records-bad-id.acceptance.test.ts#L21))
- `GET /station-runs/{id}/records` reads a `limit` that is not a whole number above 0 as the default. ([validated by answers the default page of 50 of 51 when limit=%s](../../apps/api/src/routes/bad-requests.test.ts#L71))
