# Reading runs

The floor answers what runs it holds and what visits a run made through four read routes. This spec says which filters the list of runs requires and takes, how it pages, what the route of one run answers, and what the routes of the visits of a run answer. The website's page [HTTP API](../../website/src/content/docs/specs/http-api.md) lists the routes, and the design page [api_sketch](../../docs/api_sketch.md) has the sections "Assembly runs" and "Station runs". How a run walks its line is in [runs](../runs/spec.md), the live feeds are in [live](../live/spec.md), and the shape of a refusal is in [errors](../errors/spec.md).

## The list of runs

- `GET /assembly-runs` requires at least one of the filters `line`, `repo`, `withoutRepo`, `subject`, `open` and `since`, and answers 400 without one.
- `GET /assembly-runs` with `withoutRepo=true` lists only the runs that have no repo, and answers 400 when `repo` is asked for beside it.
- `GET /assembly-runs` with `open=true` lists the open runs, and with any other value of `open` it lists the settled ones.
- A `since` that is no date is ignored, and it does not count as the one filter required.

## Pages

- `GET /assembly-runs` lists the newest run first, 50 runs a page unless `limit` says otherwise, and never more than 200.
- `GET /assembly-runs` answers a cursor to read on from only when the page is full.
- A cursor that `GET /assembly-runs` did not hand out is answered 400.
- `GET /assembly-runs` reads a `limit` that is not a whole number above 0 as the default. ([validated by answers the default page of 50 of 51 when limit=%s](../../apps/api/src/routes/bad-requests.test.ts#L71))

## One run

- `GET /assembly-runs/{id}` answers the run with its bag, its cost and the node it is at as `currentNode`, which is null when no visit of the run is open.
- `GET /assembly-runs/{id}` answers 404 for an id that names no run.

## The visits of a run

- `GET /station-runs` requires the filter `run`, and answers 400 without it.
- `GET /station-runs` lists every matching visit of the run in one answer, with no page and no limit, and answers an empty list for a run the floor does not hold.
- `GET /station-runs` takes the filters `node`, `station` and `since`, and with `open=true` it lists the visits with no report, with `open=false` the reported ones, and with any other value of `open` all of them.
- `GET /station-runs/{id}` answers one visit, and 404 for an id that names no visit.
