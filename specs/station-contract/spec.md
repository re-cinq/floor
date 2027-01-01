# Station contract

The station contract is all a station author sees of Floor: a brief going in and a report coming out. This spec says what a station declares, what a report may say, how the bag fills a need and what a visit fixes when it opens. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, and the website's pages [station](../../website/src/content/docs/concepts/station.md), [the bag](../../website/src/content/docs/concepts/bag.md) and [run semantics](../../website/src/content/docs/specs/run-semantics.md) say the same for whoever writes a line. How a run walks from one visit to the next, and what happens when a node cannot be opened, is in [runs](../runs/spec.md). How the sink reads the outcome of an agent's visit, which reaches the store without the check that `POST /events` makes of a report, is in [dispatch](../dispatch/spec.md) and [agent-pods](../agent-pods/spec.md), and this spec leaves the sink to them.

## What a station declares

- A station version declares, by name, what it needs, what it produces and the outcomes it can report.
- A station lists at least one outcome, and a put of a station whose `outcomes` is an empty list is refused with 400. ([validated by is still read, and its visit opened, when the version is already stored](../../apps/api/src/routes/station-outcomes.test.ts#L29), [validated by is refused on $method with 400, naming outcomes, and stores nothing](../../apps/api/src/routes/station-outcomes.test.ts#L21), [validated by creates a new version and returns its hash](../../apps/api/src/routes/definitions.test.ts#L35))
- A report that gives a `value` item a value outside the `enum` its station declares for that item is answered 400 by `POST /events`.
- An agent that gives a `value` item a value outside its `enum` fails its visit.
- A station can report `failed` whether it lists `failed` among its outcomes or not. ([validated by fails the visit with 'GitHub said no' and acks the dispatch when the function throws it](../../apps/api/src/station-sdk-failed.test.ts#L35), [validated by answers 201 to a report of failed and takes $edge](../../apps/api/src/routes/events-failed.test.ts#L52), [validated by accepts outcome failed with the declared produce notes from node publish](../../packages/assembly-lines/src/report-check.test.ts#L84), [validated by appends failed when a station lists only success, and readAgentVerdict accepts failed without a malformed error](../../packages/assembly-lines/src/agent-verdict.acceptance.test.ts#L5), [validated by keeps outcomes unchanged without duplicating failed when the station already lists failed](../../packages/assembly-lines/src/agent-verdict.acceptance.test.ts#L19))
- A report that produces an item under a name its station does not declare as an output is answered 400 by `POST /events`.
- An item a visit produced has the kind its station declares for that name, and it is a `value` when the station declares none.
- A `value` an agent states in its `LORE_NODE_RESULT` line reaches the bag only when the station declares it as a `value` output, and a declared value that is not text fails the visit.
- A produce declared `from: output` is filled with everything the agent said last, stored as a blob, and it wins over a file uploaded under the same name, and of two uploads under one name the later wins.

## Reports

- A report carries one outcome, and a report that a worker or a person posts carries `failed` or one of the outcomes the station of the visit lists. ([validated by answers 400 and queues nothing for a report of the two outcomes approved and failed](../../apps/api/src/routes/events-failed.test.ts#L42), [validated by lets a visit token post station_run.reported for its own visit](../../apps/api/src/routes/events.test.ts#L203), [validated by answers 201 to a report of failed and takes $edge](../../apps/api/src/routes/events-failed.test.ts#L52), [validated by answers 400 and queues nothing for the visit token's own report of outcome shipped](../../apps/api/src/routes/events.test.ts#L307))
- `POST /events` answers 400 to a report whose outcome is not `failed` and is not one the station of the visit lists, with the detail `<node> cannot report <outcome>: its station <station> has the outcomes <list>`, and the report is not written. ([validated by answers 400 and queues nothing for a report of outcome changes_requested](../../apps/api/src/routes/events-failed.test.ts#L36), [validated by answers 400 and queues nothing for a report of outcome shipped, which station publisher does not declare](../../apps/api/src/routes/events.test.ts#L269), [validated by answers 201 to a report of failed and takes $edge](../../apps/api/src/routes/events-failed.test.ts#L52))
- Nothing refuses `cancelled` as the outcome of a report: a station that lists `cancelled` has that report taken, and a station that does not list it has it refused like any other outcome it does not list.
- A service posts its report once: when the post fails it hands its dispatch back, so its handler runs again on a later delivery, and when the post is answered 400 it gives the dispatch up for good.
- A report that arrives again for a visit that already holds an equal report leaves the visit, the bag and the walk as they are, and it fills in the worker when the first report named none.
- A report that differs from the report a visit already holds is refused with `visit "<id>" already has a different report`, and the visit keeps its first report, also when the store closed it as `cancelled`.
- The reports the store writes itself are not checked against the station: a visit past its deadline is closed as `failed`, and a visit that a start by hand closes is closed as `cancelled`, whatever its station lists.
- A node that names no station takes no report, and `POST /events` answers 400 to a report on its visit.

## The bag

- What the bag of a run holds is derived from the run's start items and from what its reported visits produced, and is stored nowhere else.
- The bag of a run starts as its start items, and what each reported visit produced is merged into it in visit order, where a later item replaces an earlier one of the same name.
- The bag is the only channel between stations, and no item ever leaves it.
- A need is filled, when its visit opens, by the item the bag holds under its name, however long ago that item was produced.
- When the bag holds the item under another name, the `bind` of the node fills the need from the item of that name.
- A need marked optional is left empty when the bag has no such item.
- A need that asks for a fresh item is filled only by an item that was produced by the visit at which a person last acted on the run or by a later visit, and until a person acts every item is fresh.
- A visit a person starts by hand opens with nothing fresh, so a required need that asks for a fresh item refuses it.
- What a failed visit produced is merged into the bag like what any other reported visit produced.
- What the visit of a node with no station produced is not merged into the bag.
- A station is given a `value` need as its text, a `file` need as `/blobs/<hash>`, and a `git` need as `<ref>@<sha>` when the item carries a sha and as `<ref>` when it carries none.

## Opening a visit

- Each visit records the station version and the agent definition version it resolved to when it opened.
- A visit opens on the station version its node pins, and on the latest version when the node pins none.
- The brief of a visit is frozen when the visit opens, so a need keeps the item it was given even when a later visit replaces that item.
- A visit of an agent station or a service station gets a deadline when it opens, and a visit of a human station gets none.
- A visit that is past its deadline has failed.

## Asking for the brief

- The brief of an open visit gives each need the item the visit was given when it opened, however late the brief is asked for. ([validated by gives branch 1 the doc blob it opened with after branch 0 reported a new doc](../../packages/store/src/dispatch-brief-given.test.ts#L96), [validated by gives branch 1 plan, bound to draft, the blob it opened with after branch 0 reported a new draft](../../packages/store/src/dispatch-brief-given.test.ts#L104), [validated by gives branch 1 the workspace at sha 9e1f after branch 0 reported another repo](../../packages/store/src/dispatch-brief-given.test.ts#L112), [validated by gives branch 1 the item "second" after branch 0 reported an item of its own](../../packages/store/src/dispatch-brief-given.test.ts#L127), [validated by gives the join the collected results ["a","b"] after a later visit produced results](../../packages/store/src/dispatch-brief-given.test.ts#L135))
- A need that was empty when the visit opened stays empty in its brief, whatever a later visit produced under its name. ([validated by gives branch 1 no notes, empty when it opened, after branch 0 produced notes](../../packages/store/src/dispatch-brief-given.test.ts#L88))

## The handler of a service

- The handler of a service is given the visit, the run, the line, the node and the iteration, and each need by name as text: a value as its text, a file as its address and a repository as `<url>@<ref>`.
- The error of a handler that throws is cut to 2500 characters before it is reported.
- The handler is given a signal that fires at the deadline of the visit, and a handler that ignores the signal is not stopped.
- A file that a handler stores through `tools.produce` is reported under its name, and it wins over a value the handler returns under the same name.
