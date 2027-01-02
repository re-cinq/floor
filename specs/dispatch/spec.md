# Dispatch

Every worker pulls its work from the floor. This spec says which tags a visit's dispatch carries, how a worker claims, acks and fails it, what happens to a call that comes late, what a cluster agent, a service and the local agents do with a claim, with a dispatch that is delivered again and with an abort, when an agent visit is held back or refused before any worker sees it, and how the outcome of an agent visit is read from its result. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "Dispatch: every worker pulls", and [api_sketch](../../docs/api_sketch.md) lists the routes. That a visit's opening enqueues its dispatch, when an abort is enqueued and what a cancel drops is in [routing](../routing/spec.md), how the floor's own loop handles an event is in [events](../events/spec.md), and what a pod posts while its visit runs is in [agent-pods](../agent-pods/spec.md).

## The queue

- The dispatch of an agent visit is tagged `kind:agent` plus the tags of its agent definition, and the dispatch of a service visit is tagged `station:<name>`.
- An event that carries no tag is given to any claim, and a claim that offers no tag is given only the events that carry none.
- A claim reaches only `station_run.dispatch`, `station_run.abort` and `agent_definition.changed` events, so no worker can claim an event that the floor's own loop handles.
- A claim is given the oldest due events first, up to the limit it asks for.

## Claiming

- `POST /events/claim` returns the dispatches whose tags the caller offers, and a caller is given a dispatch only when it offers every tag the dispatch carries.
- A dispatch that a worker holds is not returned to another claim, so no dispatch is held by two workers at once.
- A dispatch whose worker died is claimed again by another worker once five minutes have passed since its claim was last renewed, or since the claim when it was never renewed. ([validated by gives worker B at 12:10 a dispatch worker A last renewed at 12:04, and worker C at 12:11 nothing](../../packages/store/src/events-renew.test.ts#L60))
- `POST /events/{id}/ack` ends the work on a dispatch: an acked dispatch is never returned by a claim again.
- `POST /events/{id}/fail` puts the dispatch back on the queue, to be tried again after a backoff, and dead-letters it at once when the failure is permanent.
- A launch that fails is failed back to the queue and counted as an attempt, and after 8 attempts the dispatch is dead and nobody will work the visit.
- A worker that holds the dispatch of a visit that is already reported, whose run has ended or that the floor does not have is refused the brief, launches nothing, lets go of what it holds for the visit and acks the dispatch.
- A cluster agent in Kubernetes that is told to stop finishes the dispatches it holds and claims nothing more.
- `POST /events/claim` requires a list of tags and a limit that is a whole number above zero, which has no upper bound, and it answers 204 with no body when it claims nothing.
- A claim made with a cluster token offers only the tags of its cluster and `cluster:<id>`, and any other tag it names is left out without a refusal.
- `POST /events/{id}/ack` and `POST /events/{id}/fail` answer 204, also for an id the floor does not have and for an event that is already acked, dead or dropped. ([validated by answers 204 to $settled of event 999999999 with $caller](../../apps/api/src/routes/events-settle-unheld.test.ts#L18), [validated by answers 204 to $settled of an event $state since 23:00 and leaves it as it was](../../apps/api/src/routes/events-settled.test.ts#L33), [validated by acks the claimed event](../../apps/api/src/routes/events.test.ts#L160), [validated by requeues on a non-permanent failure](../../apps/api/src/routes/events.test.ts#L185), [validated by $does the event worker-b has taken from it](../../apps/api/src/routes/events-renew.test.ts#L124))
- `POST /events/{id}/fail` requires an error text and a `permanent` flag, and the error becomes the last error of the event.
- A cluster token that acks or fails an event which its own cluster was not the last to claim is answered 403. ([validated by answers 403 to $settled of a dispatch $history and leaves it as it was](../../apps/api/src/routes/events-settle-unheld.test.ts#L33))
- `POST /events/{id}/renew` answers 204 to the worker that holds the claim, which restarts the five minutes, and 409 with nothing changed to a worker that does not hold it. ([validated by answers 204 to worker-a and keeps its four minute old claim from worker-b two minutes later](../../apps/api/src/routes/events-renew.test.ts#L54), [validated by answers 409 to worker-a once worker-b has taken over its six minute old claim](../../apps/api/src/routes/events-renew.test.ts#L41))
- `POST /events/{id}/renew` requires an `x-worker-id` header, and it answers 400 to an empty one, as `POST /events/claim`, `POST /events/{id}/ack` and `POST /events/{id}/fail` do. ([validated by answers 400 to $call $given and leaves the event as it was](../../apps/api/src/routes/events-renew.test.ts#L92))
- `POST /events/{id}/renew` is for a service token alone. ([validated by answers $statusCode to a renewal with $caller](../../apps/api/src/routes/events-renew.test.ts#L74))

## Late calls

- A worker that renews its claim keeps it while it works, so no handler runs for one dispatch in two such workers at the same time. ([validated by keeps a dispatch claimed at 12:00 and renewed at 12:04 from another worker's claim at 12:06](../../packages/store/src/events-renew.test.ts#L17))
- A worker that renews no claim, such as a cluster agent or a station of an older SDK, holds its claim for five minutes only, so a second worker may be given a dispatch the first is still working on. ([validated by gives worker B nothing at 12:04 and the dispatch worker A claimed at 12:00 and never renewed at 12:06](../../packages/store/src/events-renew.test.ts#L26))
- An ack or a fail that names a worker whose claim another worker has taken over changes nothing. ([validated by leaves a dispatch with $history that worker B took at 12:06 unchanged when worker A $does it at 12:07](../../packages/store/src/events-former-holder.test.ts#L33), [validated by answers 204 to worker-a's $settled once worker-b has taken its claim, and leaves the event as it was](../../apps/api/src/routes/events-renew.test.ts#L108))
- An ack or a fail on the service token that names no worker settles the dispatch whichever worker holds its claim, so one from a worker whose claim another worker has taken over ends the claim of the new holder. ([validated by leaves a dispatch worker B holds $outcome when $caller $does it at 12:07](../../packages/store/src/events-former-holder.test.ts#L48), [validated by $does the event worker-b has taken from it](../../apps/api/src/routes/events-renew.test.ts#L124))
- An ack or a fail on a dispatch that is already dead changes nothing, so a dead dispatch keeps its last error and is never acked. ([validated by keeps an event $state at 11:00 as it was when a call naming no worker $does it at 12:00](../../packages/store/src/events-settled.test.ts#L20))

## The kinds of worker

- A cluster agent that claims the dispatch of an agent visit creates one `Agent` resource for that visit.
- A service claims the dispatches tagged with its station and runs its handler on the brief.
- A service names itself with a worker id of its own and renews the claim of every dispatch it holds each minute until that dispatch is settled, and it stops renewing at the deadline of the visit in hand. ([validated by runs each of two claimed visits once when the first takes six minutes and the other replica polls](../../apps/api/src/station-sdk-renewal.test.ts#L112), [validated by sends no renewal for event-1 or the waiting event-2 once the deadline of visit-1 has passed with its handler still working](../../packages/station/src/renewal.test.ts#L182))
- A service handler that throws has failed its visit, which is reported `failed` with what was thrown.
- A service whose brief or report could not reach the floor has failed nothing on the visit: it fails the dispatch back to the queue, which counts as an attempt, and its handler runs again when the dispatch is delivered again.
- A cluster agent dead-letters a dispatch itself when the launch is refused for a reason no other attempt can change, and every other failure of a launch is failed back as one to try again. ([validated by dead-letters the dispatch of v1 with the message of a LaunchRefused](../../packages/agent-runner/src/claim-loop-refused.test.ts#L46))
- A launch is refused, and its dispatch dead-lettered with the reason, when the brief carries no settings, when an MCP server asks for a gateway token the brief does not carry, when two MCP servers that ask for a gateway token have names that fold to one pod variable, and when the definition names secrets and the brief names no repository Secret. ([validated by rejects with a LaunchRefused](../../apps/cluster-agent/src/kube/kube-launcher.test.ts#L133))
- A cluster agent asks for at most 10 events in one claim and handles them all at once, and it holds no limit on how many Agents run in its cluster at a time.
- A cluster agent that claimed nothing rests 5 seconds before it claims again, and one that claimed something claims again at once.
- A cluster agent that cannot reach the floor treats the claim as one that found nothing and goes on, so it survives a floor that is down or not yet up.

## A service that is refused or told to stop

- A service whose report the floor refuses with 400 dead-letters its dispatch with the floor's reason, and the sweeper then fails the visit with that reason.
- A service that is told to stop lets the visit in hand finish and claims nothing more.

## A dispatch delivered again

- A dispatch that is delivered again for a visit whose Agent already exists creates no second Agent and is acked, and it replaces the visit's token key and gateway token keys in the Secret with those of the newest brief.
- When the second ask of the brief cannot reach the floor, the dispatch is failed back and the Agent of the visit, made just now or found, is left running, and the retry finds it.

## Aborts

- A cluster agent that claims `station_run.abort` deletes the visit's Agent and removes the visit's token key and gateway token keys from the Secret, and an Agent that is already gone, or a key that cannot be removed, is no error.
- An abort whose Agent cannot be deleted is failed back to the queue and tried again like a dispatch.
- A service that claims `station_run.abort` acks it and does nothing, since it holds nothing between visits.
- The abort of a visit whose dispatch a cluster claimed carries the tag `cluster:<id>` of that cluster and only its agent can claim it, so once the abort is acked no Agent of the visit is left running. ([validated by carries kind:agent and cluster:east after $ending](../../packages/store/src/assembly-run-store-abort-claimer.test.ts#L52), [validated by is claimed by cluster:east and not by cluster:west, which offers kind:agent and claims first](../../packages/store/src/assembly-run-store-abort-claimer.test.ts#L90), [validated by answers 204 to west's claim and hands east the abort of the dispatch east claimed](../../apps/api/src/routes/events-abort-claimer.test.ts#L40))

## The local agents

- The local agents, which [local-floor](../local-floor/spec.md) describes, run the claim loop of a cluster agent and start the agent's command on the host where a cluster agent creates an `Agent`.
- A visit whose model belongs to a vendor with no local command, which is `opencode` or `exec`, cannot be launched locally, and its dispatch is failed back.
- A dispatch that is delivered again for a visit the local agents already run starts no second command. ([validated by starts 1 CLI and posts no init failure when a running visit with $workspace is launched again](../../packages/agent-runner/src/local-cli-launcher-redelivery.test.ts#L141), [validated by acks a dispatch with $workspace that was failed back after its launch and delivered again, with 1 CLI started](../../packages/agent-runner/src/local-cli-launcher-redelivery.test.ts#L166))
- The local agents that claim `station_run.abort` end the command of the visit.
- The local agents that are told to stop end every command in flight and post nothing more for those visits, which then wait for their deadline.

## The model check before dispatch

- When an agent visit opens, the floor judges its model against the catalogs of the live clusters whose tags cover the tags of the dispatch, and when every such cluster answers no, the visit fails at once and no `Agent` is created.
- A visit whose model some such cluster lists, or cannot verify, is dispatched as before, and so is a visit when no cluster has a catalog.
- An agent that names a fallback model is refused only when every such cluster answers no for the fallback too.
- A paused cluster that is live counts in that judgement like any other.
- The check reads the vendor from the model's name, and a model of no known vendor is never refused.
- A cluster answers no for a model only when its catalog has an entry for the model's vendor that read without an error and does not list the model under exactly that id, and a cluster with no entry for the vendor, or with an entry that failed, cannot verify.
- On a cluster whose catalog has `foundry` entries for a vendor, those entries alone decide, whatever the vendor's other entries list.
- The refusal of a model that no cluster can run reads `agent <id> names model <model> and fallback <fallback>, which no cluster can run (catalog refreshed <time>)`.

## A provider out of credit

- When an agent visit reports an error that says the model provider is out of credit, the floor holds every agent dispatch still on the queue back for five minutes.
- That hold leaves alone a dispatch a worker has already claimed, and the dispatch of a service station.
- The hold never moves a dispatch earlier, and a dispatch that is enqueued after the hold began is not held.
- The floor reads "out of credit" from the error text of an agent visit's report, by five wordings: `credit balance is too low`, `exceeded your current quota`, `insufficient_quota`, `insufficient credits` and `prepayment credits are depleted`.

## The outcome of an agent visit

- The outcome is read from the text of the agent's result: a `LORE_NODE_RESULT:` marker is read first, then a `REVIEW_RESULT:` verdict, which is `APPROVED` for `success` or `CHANGES_REQUESTED` for `changes_requested`, and with neither the outcome is `success`, unless the agent did not upload a file its station declares, which fails the visit as [agent-pods](../agent-pods/spec.md) says.
- A `LORE_NODE_RESULT:` marker that is there and cannot be read makes the outcome `failed`, and a `REVIEW_RESULT:` line that names neither `APPROVED` nor `CHANGES_REQUESTED` is read as no verdict.
- A station with `result_required: true` takes no `success` from silence: an agent that printed neither marker is reported `failed`.
- A `LORE_NODE_RESULT:` marker counts only at the start of a line, the last marker wins, backticks around it are dropped, and it holds either a bare outcome or a JSON object with `outcome` and `produced` (or `extras`).
- An agent that printed a `LORE_NODE_RESULT:` line reports the outcome it names whether or not it uploaded the files its station declares.

## The outcomes a station lists

- An agent may always report `failed` by its marker, whether or not its station lists it, and a marker that names any other outcome the station does not list makes the outcome `failed`.
- The outcome the floor reads from an agent's result is `failed` or one of the outcomes the agent's station lists, by either marker, so a `REVIEW_RESULT: CHANGES_REQUESTED` from an agent whose station does not list `changes_requested` fails the visit. ([validated by fails the visit, naming changes_requested and the listed approved, when the station does not list changes_requested](../../apps/api/src/routes/sink-review-verdict.test.ts#L36), [validated by reads an outcome only this station declares](../../packages/assembly-lines/src/agent-verdict.test.ts#L19), [validated by reads failed though the station does not declare it](../../packages/assembly-lines/src/agent-verdict.test.ts#L23), [validated by fails on an outcome the station does not declare, quoting the line](../../packages/assembly-lines/src/agent-verdict.test.ts#L72), [validated by fails REVIEW_RESULT: APPROVED, naming success and the listed approved, when success is not listed](../../packages/assembly-lines/src/agent-verdict.test.ts#L102), [validated by falls back to REVIEW_RESULT when there is no marker](../../packages/assembly-lines/src/agent-verdict.test.ts#L91))
- When an agent's text holds more than one `REVIEW_RESULT:` verdict the last one decides, as it does for the marker.
