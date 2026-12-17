# Decisions made while building

The plan left these open, or the running system closed them differently from the plan. Each is a choice and not a fact, and the reason is given so it can be argued with. Newest last.

## The walk

**A node that can never open fails its run.** When the store refuses to open a node, because a required need is not in the bag or its station is gone, the run is settled as `error` with the refusal as its reason. The alternative was a run with nothing open and nothing queued, which waits forever and looks healthy.

**A line ends a run as failed at a node, and the outcome is always `failed`.** A line names `fail: <node id>` beside `exit`, and a run arriving there settles as `failed`. Before this a line could only reach the exit, which is `success` whatever led there. So every line that wanted a failed run wrote a self-edge with `iteration_max: 1`, a retry nobody wanted, for a run that then settled as `iteration_max`. A node was chosen over an edge target that is no node (`to: "@fail"`) because it reads like the rest of a line body, shows on a graph, and needs no special case where edges are checked. The run takes `failed` and not the outcome that led there. An `always` edge after a `success` must not settle a failed run as `success`, and the outcome that did lead there is in the reason.

**A start by hand is one that carries no iteration.** The plan said a start event with a name other than `node.<id>.start` closes open human visits. The kernel restarts the walk at any visit a person asked for, whatever the event was called, so the rule follows what the kernel does: the walk posts an iteration, a person does not.

**A report on a run that has ended is kept, and moves nothing.** A pod that finishes after its run was cancelled still has its report written. Refusing it would have rolled the write back and lost what the agent did.

**The brief of a visit whose run has ended is refused.** A cancel or a fail leaves open visits without a report, and drops only the dispatches nobody had claimed. A dispatch a worker held at that moment is failed back to the queue, or reclaimed after its worker dies. Its brief used to be answered, so a pod started for a finished run, sometimes after the visit's abort had already been handled. The refusal is in the brief and not in the claim, because the brief is the one thing every launch asks for: the claim's filters stay the same in both stores, and the worker acks the dispatch as it does for a reported visit. A start by hand reopens the run, and the brief of the visit it opens is answered.

**A worker asks for the brief again after it launches a visit.** A brief answered just before a stop committed still leads to a launch. When a second claim loop serving the same tags handles the stop's abort during that launch, the abort finds nothing to delete and the Agent is created after it. The second ask closes that window without a lock between processes: a stop that committed before it is refused there, and the worker deletes what it just made; a stop that committed after it queued its abort once the Agent existed. Ordering a visit's events inside one process would not cover two processes, such as the old and the new cluster agent during a rolling deploy. It costs one more request per launch. A refused brief makes the worker abort the visit whether it is heard before the launch or after, so the retry of a dispatch whose abort failed still deletes what was left; both launchers take an abort of a visit they never started as nothing to do.

**A refusal is never retried.** The store throws `Refusal` for a request it will never accept. The loop dead-letters such an event at once, and retries anything else with backoff. Before this every failure was retried eight times, including the ones that could not succeed.

**A start by hand reopens a finished run.** Whatever it settled as, a start posted without an iteration takes the run back to open, closes as `cancelled` any visit its settling left open, and opens the node. The walk goes on from there and settles the run again. A person asking for a station on a done run means it. A new run would lose the bag and the history. The subject index keeps one open run per subject, so a run whose subject another open run holds is refused, naming that run. The walk's own start, with an iteration, is still refused on a finished run, so a stale walk event never brings one back.

**An edge has a second limit, `unattended_max`, that a person acting restarts.** `iteration_max` counts across the whole run, and a run that goes back to a person many times lives long. A line that wanted "escalate once in each human round" had to build it from a note file and prompt text, with `iteration_max` left as a tripwire that ends the run. The new count starts again when a human station reports or a node is started by hand, the same boundary the node ceiling already uses. It is a second key and not a change to `iteration_max`: resetting every count at a human report would change lines that run today, and would take away the one way to cap how many times a run goes back to a person. Spending it settles the run as `iteration_max`, with the reason saying which budget, so nothing that reads outcomes has a new one to learn.

**A need can ask for a fresh item, and nothing leaves the bag.** A run that goes back to a person many times carries every item it ever produced, and a station was handed a verdict or a briefing from a round long past. Two ways to stop that were on the table: let a node clear items when it reports, or let a need say it wants only what was produced since a person last acted. The need's key won. It needs no stored state and leaves "the bag only grows" true, so a run's history still explains every item. It also uses the boundary `unattended_max` already has, so a line learns one idea and not two. The cost is that each consumer marks its own need, where a clearing node would have said it once.

## Events

**`station_run.abort` means "let go", and is posted at every visit's end.** The plan posted it on cancel only. A cluster agent deletes a pod and its secret keys when it claims one, and nothing else tells it a visit is over, because the pod reports to the floor and not to the agent. It is posted only when a worker claimed the dispatch. A separate `station_run.ended` would be a cleaner name and was not worth a second event and a second handler.

**Internal events say whose run it was.** `internal.run.started` and `internal.run.settled` carry the line, repo, subject, outcome and reason. A line started by one needs a repo to run in, and had no way to learn it.

**A line never starts on an internal event of its own runs.** Otherwise a line declaring `internal.run.settled` starts itself without end. Two lines starting each other are not stopped.

**`when` compares text.** The plan's own examples write `draft: false`, a boolean, against a payload field. Comparing text forms makes `false` match `false` and `412` match `412` with no type rules to learn.

## The agent's pod

These were learned from the subsystem's source and from running it. Most of them were wrong in the first version and could not have been caught by a test of ours.

**The sink takes one event per request.** The plan assumed a stream of newline-delimited JSON. The supervisor posts each event by itself, in an envelope.

**The brief names the earlier visit, not its archive.** The subsystem resumes a conversation by an id it also hands to the agent as its session id, which must be a uuid. `sessionRef` on a report is still the archive's hash, so the blob store and its reaper are unchanged. The floor finds the archive by the visit that saved it.

**The floor serves the agent's settings.** The subsystem starts Claude pointing at a file it fetches from the recipe's skill registry. With no registry the agent dies at once. `/skills/settings.json` is served with no credential, because the pod's init presents none, and so holds nothing secret.

**Agents run with their tools allowed.** `permission_mode` is `bypass` unless the definition sets it. A pod has nobody to answer a prompt.

**A station keeps its one finished run.** A history limit of 0 makes the subsystem's controller delete a finished `Agent` and then run it again from its cache. A visit that had succeeded ran its agent twice. This is worth reporting upstream. lore keeps 3 and never sees it.

**A prompt is told where things are.** `{<name>_path}` for everything with a place in the workspace. With no repo cloned the agent's working directory is `/`, and a prompt saying `note.md` sends the file where nothing looks. A value need of the same name wins.

**The cluster names the model's secret.** The plan gave the cluster agent the secret and the floor the model. What was missing is that a cluster may hold something other than the usual API key. `FLOOR_MODEL_SECRET_KEYS` says so, per model family.

**Skills and MCP servers are declared on the agent definition, by url.** They shape the agent, so they sit with its model and prompt, and the station contract is unchanged. The cost is that a url is true of one environment. Lore's cluster agent owns both addresses and its definitions name none. The same split can be added here later, with definitions naming a server and the cluster saying where it is, without breaking one written this way.

**What reads `config`.** `skills`, `skills_source`, `mcp_servers`, `disallowed_tools`, `env`, `secrets`, `permission_mode`, `max_turns`, `model_secret_key` and `pod_resources`, under the names lore uses, so a converted definition needs no renaming. They are checked when a definition is put, so a mistake is refused then and not found by a pod.

**A definition sizes its own pod.** `pod_resources` on the definition's config becomes the `resources` of the agent's container. Unset, the subsystem's default applies. The floor holds no default of its own, since what a pod needs is the agent's business and what a cluster can give is the operator's.

## Converting lore

**Prompts are kept as lore wrote them.** So the floor bends where they need it. The repo is cloned at `target`, where they look for it. What an agent prints can be handed on as a file, `from: output`, since they answer in their output and lore's floor parsed that in a hook.

**A hook becomes a station, and its failure ends the run as an error.** Lore posted a review from code that ran after the review node. Here that is `post-review`, a station with no edge for `failed`, because a review nobody could post is not a run that went well.

**What a line's file does not say is written down by hand**, in the converter's `known-lines.ts`: what starts a line, what it is given, what lore's floor did around it. Reading that out of lore's code by machine would be guessing.

## GitHub

**GitHub's client is not the floor's, and is not in this repository.** The floor holds no provider client, and checking a webhook's signature or posting a review is provider knowledge. lore owns GitHub. It posts GitHub's events to `/events`, and it runs a service station for every GitHub action a line takes. `@floor/github` held all of this and was deleted. The floor runs the two apps it always did.

**The receiver flattens.** A line's templates read top-level fields, so the receiver lifts what a line may want out of GitHub's nesting and names it plainly. The alternative, templates that reach into nested payloads, puts a path language into every line.

**A choice about the past is a station, not a condition.** A push is reviewed in full or rechecked depending on whether a review already ran. `when` compares fields of one event and was left that way. A router line makes the choice and asks for a line by name. The other ways were a receiver that looks things up, or a `when` that can ask about past runs, which is the first step to a query language in every line.

**A review is always a comment.** Never an approval or a request for changes, whatever the agent's verdict, as in lore. A person decides.

## Service stations

**A function that throws has failed its visit; a floor out of reach has failed nothing.** The SDK reports the first as `failed` with what was thrown. The second hands the dispatch back to the queue, since the visit itself may be fine.

**A service does nothing on abort.** It holds nothing between visits. The SDK acks the event so it does not sit in the queue.

**A station reads files from the floor it talks to.** The brief gives a file's address as a pod reaches it, which on a laptop is a name the host cannot resolve. The SDK takes the path and uses its own address.

**Files go through tools, values through the return.** `tools.produce` uploads at once and the SDK names the file in the report, so a station never handles a blob hash.

## The API

**Bodies are `camelCase`.** The plan wrote `dedupe_key` and `not_before`. Every type in the code is `camelCase`, and one spelling is fewer mistakes than two. Authored YAML stays `snake_case`, and `floor-pipeline` (`packages/pipeline`) converts it.

**`not_before` is `availableAt`.** The lint rule against negative names flagged it, and the positive name says the same thing.

**A visit's token reaches what a visit needs, and the floor says so in one place.** It reached nearly every route, because the routes that checked who called were the ones somebody had thought to check. An agent in a pod holds that token, and with it could change a definition, start or cancel any run, and claim another worker's events. Now a route is a service's alone unless it is marked as open to visits, and ten are. A test walks every route the server has and asks each with a visit's token, so an eleventh is a failing test and not a surprise.

**A visit's token is minted when its brief is asked for**, not stored at open. It is an HMAC over the visit and its deadline, so checking one costs no query and nothing has to be kept.

**Git asks for its credential when it needs one.** The floor is the subsystem's git credential broker, as lore's API is in production. The pod holds its visit token and the floor's address, and git's helper trades the one for a token at the moment it authenticates. The other way was to mint a token at dispatch and write it to a secret. A GitHub App's token lives an hour and a visit may run longer, so that way fails on the push, which is the last thing a visit does.

**The floor decides who may have a credential; a provider mints it.** The floor knows the visit, its needs and their access. It holds no GitHub client, so it asks the provider at `FLOOR_GIT_CREDENTIAL_URL`, over HTTP: `{ repoUrl, access, runId, visitId, start }` in, `{ username, password }` out, answered inside twenty seconds. The run and the visit are named so the provider can decide by the run, not only by the repository: refuse one that has ended, or one whose starter may not write. `start` is how the run was started, as the floor knows it: `{ "kind": "schedule", "name": "<the schedule's name>" }` for a run one of the floor's schedules started, `{ "kind": "service" }` for any other. The floor keeps this on the run when it creates it, and only a schedule posts its own tick, so a service cannot start a run that reads as a schedule's.

**A run started by a run is started the way that run was.** A scheduled run that starts another, through a service station's visit or through a line that starts on its `internal.run.settled`, would otherwise start a run that reads as a service's, which a provider that decides by who started the run refuses. So the new run takes the schedule of the run that started it, and a run started by that one takes it again. The provider is told `{ "kind": "schedule", "name": … }` as for the first run and cannot tell the two apart: the schedule vouches for what its runs start. The floor reads which run starts another from two things no caller chooses. One is the visit token a start request is made with: the token names the visit, the visit names its run, and the request's body is not read for it. A start made with the service token names no run and stays a service's, whatever it says. The other is the run an internal event is about, and only the floor writes an internal event: one posted to `/events` is refused. An agent's visit starts no run. Its token is held in a pod, and a prompt that went wrong could otherwise start any line on any repository under its schedule's name. lore is that provider. A queue would not do, because git waits thirty seconds for its answer.

**The provider is asked with a token of its own.** The floor presents `FLOOR_GIT_CREDENTIAL_TOKEN`, never `FLOOR_SERVICE_TOKEN`. The service token opens the whole floor, and the provider is another system. A floor with a provider URL and no token for it refuses to start, so the gap shows at deploy and not on the first push.

**A visit gets a credential only for a repository it has a `git` need for,** with the access that need declares, and only until it reports. A read need gets one too, so a private repository can be cloned.

**The token is good for one repository's contents.** Not pull requests, not workflows, not the rest of what the app may do. It is minted each time and never kept. A token given outright, `GITHUB_TOKEN`, is never handed to a pod, because it belongs to a person and cannot be narrowed.

**Without a provider, a visit that would write is not dispatched.** Its brief is refused. The other way is an agent that works for an hour and then cannot push.

**The agent pushes its own commit.** lore's `code-review-refine` prompt has the agent commit and never push, and nothing in lore pushes for it: not the floor, not the subsystem, not a hook. The fix stays in the pod. Here the converter adds the push to the prompt, after lore's own words, and gives the station write access. Only the pod holds the commit, so only the pod can push it.

**A pod that may write commits as Floor Agent.** git refuses to commit for nobody, and a pod is nobody until it is told. The cluster agent sets git's own variables on every visit with write access to a repository, as lore does, and an agent definition's `env` may name someone else. The name is floor's and not lore's, so a commit is not taken for one lore made.

**A review's inline comments are read from the pull request's list.** GitHub's list by review names the file and never the line. The pull request's own list names both, and each comment's review. A comment whose line has since changed keeps the line it was written on.

**`code-review-reply` is started by a person's review, never a bot's.** The post-review station posts reviews that ask for changes. Without `sender_type` in the line's `when`, each of those would start a reply to itself.

**A repository's name is kept lowered.** GitHub reads `re-cinq/Otto` and `re-cinq/otto` as one repository, and says `Otto` in its webhooks whatever a person typed. The store lowers the name where a run is written and where one is looked for, so both find the same run. A branch is kept as written, because git reads its case. So is a value such as a pull request's address, which the floor does not know to be an address. Runs written before this keep the spelling they had.

**What floor posts says that floor posted it.** On a laptop floor posts as the same GitHub App production lore does. Its first real review landed beside one of lore's that said the opposite, under the same name. Every review and reply now ends with a line saying it is floor's, and of which visit.

**A stranger's review starts nothing.** Anyone may review a pull request on a public repository and ask for changes. What the review says becomes the task of an agent that may push, so `code-review-reply` starts only for a review GitHub attributes to an owner, a member or a collaborator.

**What an agent said is read from wherever it said it.** Claude ends its stream with a line that repeats its answer and gives its cost. Gemini ends with a status and its counts, and says its answer in pieces along the way. Codex ends each turn with `turn.completed` and its counts, or `turn.failed` and why, and says its answer in the `agent_message` items it completes. When the last line carries no words, the floor puts the answer together from Gemini's pieces, or takes the last message Codex completed. Without that such an agent's verdict read as empty, which passes as success.

**A pipeline is one file, and the tool that reads it is a client.** An assembly line with every station, agent definition, prompt, file and schedule it needs, in YAML. `floor-pipeline` exports one, imports one, and runs a folder of them. It adds no way into the floor. It uses the routes any client uses, so what it can do, HTTP can do.

**Seeding is migrations: ordered, each once.** The other way was a folder the floor is made to match at every deploy. Then an edit made over HTTP is lost at the next deploy, and nobody is told. Here a file that ran is not run again, so what a person changed stays until a later file says otherwise. A file that ran and was changed since is refused, because a change is a new file.

**The floor remembers which files ran, and runs none.** It keeps each file's name and the sha256 of what it held. Applying a file stays outside, in the tool.

**A file holds a line's files by their content.** The floor keeps them by their hash, and a hash is no backup.

**The floor holds no price.** Gemini counts tokens and names no cost, so somebody has to multiply. lore keeps a table in its code, which goes stale and is changed by a release. Here an agent definition states what its models cost, beside their names. A visit is priced when it ends, at what its definition stated then, so a price that changes changes no visit already run. A model with no price stated is named and left out, so a cost that is short says so.

**An agent's counts are kept model by model.** An agent calls more than the model it was given, and each has its own rate. The floor first kept the totals alone, and could no longer tell a cheap model's tokens from a dear one's.

**A laptop with a gcloud login reaches Gemini through a relay.** A pod is given variables, and a gcloud login is a file that opens a whole account and never expires. So the file stays on the laptop. A relay there asks Vertex AI as its owner, and the pod holds a key made for one walk, which opens the relay and nothing else. A one-hour token was tried first and Google refused it, for want of a quota project.

**The visit token is in the Agent resource, in the clear.** The subsystem reads the broker's credential from the Agent's parameters and has no secret reference for it. The token opens one visit's files and one visit's repositories, and stops working at the visit's deadline.

**A run has one cursor, and Postgres keeps it.** A record's `seq` counts within a visit and a kind, so a viewer of a run had five cursors a visit and no order between them. The journal, `run_feed`, numbers everything in a run in one sequence. Triggers write it and not the code. Records, visits and runs are written in at least seven places, and the eighth would have forgotten.

**The journal has no gaps, at the price of a lock.** A sequence skips a number when a transaction rolls back, and a viewer cannot tell a skipped number from a lost frame. So an entry takes the run's advisory lock and the next number. Writers of one run wait for each other until they commit. Writers of different runs do not.

**Live is a WebSocket a run, and lore relays it.** The browser subscribes and unsubscribes on the socket lore already gives it. lore-api opens a socket to the floor for that one run and closes it on unsubscribe. So the floor has no channels, no subscribe messages and no browser sessions, and a connection's life is the subscription's.

**A refused viewer is told by a close code.** The floor takes the upgrade up and then closes with 4401, 4404, 4400 or 4429. A refused upgrade has an HTTP status that few WebSocket clients show.

**A slow viewer is dropped, not waited for.** What waits to be read is held in the floor's memory. Past 4 MB the connection is cut, and the viewer comes back with its cursor and replays from the journal.

**What a viewer says is answered `unsupported`.** The way in is kept for a person's word to a running agent. Answering now, instead of ignoring or closing, means giving it a meaning later breaks no client.

**A run list is ordered by when the run began, and the cursor carries both columns.** The list said newest first and ordered by `id`, but a run's id is a random uuid, so a page of fifty was an arbitrary fifty and the cursor walked them in no order anyone could name. The list is now `created_at desc, id desc`, the order of the index that was already there. The cursor is the last run's `(created_at, id)`, so two runs created at the same instant are neither repeated nor skipped at a page boundary. The timestamp travels as Postgres wrote it, microseconds included. Through a JS `Date` it would lose them and put a run back on the page it had just left. The cursor is an opaque string the client hands back unchanged, and one the floor did not make is refused 400. A run carries `createdAt` on the wire, since a client that orders by it has to be able to read it.

**A run with no repository has a null `repo`, and null is a repo of its own.** Some work belongs to no repository: a tick that fans out, a run per Slack channel, an org-wide sweep. Such a run used to carry a made-up repo, or was refused. An empty string was the cheap way, since the unique index on `(repo, subject_key)` would have gone on working untouched. It was not taken, because every reader would then have to know that `""` means "none". The index is `nulls not distinct` instead, which needs Postgres 15, so two repo-less starts on one subject join as two starts on one repo do. A line with a `git` argument is refused a start without a repo, since its stations would have nothing to clone. The run list asks for these runs with `withoutRepo=true` and not with an empty `repo`, so a caller who sends an empty string by accident is not answered with them.

## Operations

**The subsystem is installed in the floor's own namespace**, `floor-agents`. Its controller reconciles one namespace, so it sits beside another install without touching it. The cluster-wide CRDs are applied only when missing.

**The subsystem's manifests are vendored; its images are pinned by label.** Upstream's `deploy/` at the v0.11.6 tag still pins v0.11.3. What a digest is, is read from the image, not from where it was found.

**The floor's port on a laptop is 8180.** 8080 is lore's floor, and running the two side by side is the point.

**One chart, one image, one version.** Both apps are built into one image and the chart picks which to run. `version` is the tag of that image, so the API and the cluster agent cannot be deployed at different versions of the brief they exchange.

**Every replica serves; one runs the loop.** The plan made `/readyz` the lease. Then a second replica is never ready, `helm install --wait` never returns, and a rolling update waits for a pod that cannot be ready while the old one lives. The API keeps nothing between requests, so nothing is lost by letting every replica answer. `/readyz` is now "can reach the database", and `/version` says whether this instance runs the loop.

**Readiness does not queue behind requests.** `/readyz` asked the request pool for a connection. A `/metrics` scrape (about two seconds, a dozen queries at once) or a few slow reads of a single run could hold all ten. Then `select 1` waited longer than the kubelet's default one-second timeout, and both replicas left the Service together while still working. `/readyz` now asks on a connection of its own and gives up after two seconds, and the chart's probes wait three. A busy replica stays in the Service, because taking it out only moves its load onto the other one.

**Migrating takes a lock.** Every API replica migrates when it starts, and the chart's hook Job migrates too, so three may start at once. `create table if not exists` is not safe against itself, and two of them collide inside Postgres. `migrate` now holds an advisory lock for its whole run. The second waits, then finds nothing left to do. The API still migrates at start, because a laptop has no hook Job.

**A migration runs without a statement timeout.** Since 0.19.0 every pool cancels a statement after 30 seconds, and `migrate` ran on such a pool, so 0016's index build on a 14 GB events table would be cancelled and the upgrade would stop. Each migration's transaction now sets `statement_timeout = 0` with `set local`, which ends at its commit, so the pool's later queries keep their cap ([validated by `pg.statement-timeout.acceptance.test.ts:25`](../packages/store/src/pg.statement-timeout.acceptance.test.ts#L25) [and `migrate.test.ts:52`](../packages/store/src/migrate.test.ts#L52) [and `migrate.test.ts:62`](../packages/store/src/migrate.test.ts#L62)). An index is still built without `concurrently`, which a transaction does not allow, so writes to `events` wait while it builds. On a large table, build it by hand with `create index concurrently` first; the migration's `if not exists` then skips it.

**The cluster agent stops when it is told to.** It ignored SIGTERM, so Kubernetes killed it mid-dispatch, between the three resources a dispatch creates. Told to stop, it now finishes the tick in flight and claims nothing more. Its idle sleep is cut short, and the pod is given sixty seconds where Kubernetes gives thirty. A request to the floor gives up after thirty seconds, so a floor that hangs cannot hold a stop.

**The image holds the pipeline tool and not the converter.** A job in the cluster seeds pipelines with `floor-pipeline`, so it is in the image. The converter reads a lore checkout from a person's disk, which a pod has not got, so it is built and left out.

**Pipelines are seeded by a job that waits for the floor.** A Helm hook runs when the floor's pods are created, not when they are ready, so the job asks `/readyz` until it answers. The files come from a ConfigMap the operator names. A file changed after it ran fails the job, and so the upgrade, because a change is a new file.

**The chart refuses an install it knows is broken.** An empty `version` rendered an image name no registry has, and a missing `api.existingSecret` rendered pods that never start. Both are refused before anything is applied.

**The cluster agent outlives the floor.** A claim that cannot reach the floor is a tick that found nothing. It used to end the process, which on a fresh install starts before the floor does. Since #358 the same holds for a claim answered 2xx with something that is not a list of events, which only something between the agent and the floor sends, such as a proxy's own JSON page: it ended the process too. The check sits in `@re-cinq/floor-client`'s `events.claim`, not in the claim loop, so the station SDK's loop, which also counts a failed claim as nothing found, gets it as well.

**An idle cluster agent asks every 5 seconds.** Decided 2026-12-11 (#353): the rest after a claim that found nothing doubled from 5 seconds to a minute, so an agent station on a cluster idle for 75 seconds started 30 seconds late on average and 59 at worst, and nearly every station of a one-story run paid it. The rest is now flat at `FLOOR_CLAIM_IDLE_MS`, and doubles only up to a `FLOOR_CLAIM_MAX_IDLE_MS` the install gives; the chart has a value for each and refuses a value the agent would ignore without a word (zero, a negative, text), one it would take as a fraction of a millisecond, and one above 2147483647, which Node's timer waits as 1 ms. Chosen over the floor telling a waiting agent that work is queued: the claim has no wait, neither socket speaks of a queued dispatch, and a push needs a trigger, a frame and a socket consumer in the runner, where the flat rest costs one claim, two indexed statements, every 5 seconds a cluster agent. Accepted: an idle agent asks twelve times a minute where it asked once, and a floor that is down is asked, and `onError` told, every 5 seconds.

**A cluster agent refuses a wait it cannot honour.** Decided 2026-12-11 (#357): `FLOOR_CLAIM_IDLE_MS`, `FLOOR_CLAIM_MAX_IDLE_MS`, `FLOOR_ENDED_AGENT_GRACE_MS` and `FLOOR_ENDED_AGENT_CHECK_MS` must each be a whole number of milliseconds from 1 to 2147483647, or unset or empty for the default ([validated by `loop-timings.test.ts:12`](../packages/agent-runner/src/loop-timings.test.ts#L12), [and `loop-timings.test.ts:36`](../packages/agent-runner/src/loop-timings.test.ts#L36), [and `loop-timings.test.ts:32`](../packages/agent-runner/src/loop-timings.test.ts#L32), [and `loop-timings.test.ts:47`](../packages/agent-runner/src/loop-timings.test.ts#L47), [and `loop-timings.test.ts:51`](../packages/agent-runner/src/loop-timings.test.ts#L51)). Anything else stops the agent at start with an error naming the variable, as `localAgentsSettingsFrom` does ([validated by `loop-timings.test.ts:23`](../packages/agent-runner/src/loop-timings.test.ts#L23), [and `index.test.ts:38`](../apps/cluster-agent/src/index.test.ts#L38), [and `local-agents-main.test.ts:84`](../packages/agent-runner/src/local-agents-main.test.ts#L84)). Before, zero, a negative and text fell back to the default without a word, a fraction was taken as a fraction of a millisecond, and a value above 2147483647, which Node's timer waits as 1 ms, made an agent told to rest for weeks ask the floor without pause. Chosen over falling back to the default: a typo then looks like a working setting, and the chart already refuses the same values at install, so the two now agree.

**An Agent that ended with no report fails its visit, within about three minutes.** A visit's outcome arrives only in the last event the pod's supervisor posts, and a supervisor that exits before delivering it left the visit open until its deadline, an hour for most agents, beside an Agent in phase `Succeeded`. The cluster agent now lists its Agents once a minute and posts a failed end to the sink of each visit whose Agent has been finished for two minutes, which is longer than the minute a supervisor may take over its last flush. It never posts a success: the phase proves an exit code, not that the result and the files arrived, and a failure runs the line's retry edge. An Agent's name is not proof that the visit is this agent's, since whoever may create Agents can choose one. So it posts as the visit, with the token its own dispatch wrote in the secret, and a visit it holds no token for gets no report. The sink already answers 409 for a visit that reported and 403 for another visit's token, so no route was added and no credential widened. It still opens no watch on an Agent.

**Tests have their own database.** Every suite truncates its tables. On the database a floor was running against, that deleted a visit's clean-up event between two runs.

**A blob is reaped by age as well as by name.** The plan reaped a blob "when no visit references its hash and no run is open", which on a busy floor is never. It is reaped when nothing names it and it is more than a day old.

**A settled run tells its value arguments.** `internal.run.started` and `internal.run.settled` carry `args`, the run's `value` start items by name. Whoever reacts to a run ending knows which task or pull request it was without asking the floor again. Values are small. Files and repositories are left out, since a file's ref is a blob hash and its content may be large or private.

**An agent's pod reaches the internet, the floor, and what the operator lists.** The chart ships a NetworkPolicy for the pods the subsystem runs, on by default: DNS, port 443 outside the private ranges, the floor's api. Nothing reaches a pod. The subsystem ships the same rules for its own namespace, and the floor runs its agents in another. What lore's agents call inside the cluster is not known to this chart, so it is a value.

**A release is a pushed `vX.Y.Z` tag, and the tag is the version.** Pushing the tag starts `publish.yml`. The tag is checked, the gates run again on the tagged commit, and then come the image, the five npm packages, the deploy, and last the GitHub Release with its notes. The packages carry a placeholder version on `main` and are stamped from the tag, so no commit bumps a version. It was a published GitHub Release that started it, as HALEngine and bowman-ui do. A release is now one push, with nothing to click after (2026-09-30).

**The npm packages are `@re-cinq/floor-contracts`, `@re-cinq/floor-assembly-lines`, `@re-cinq/floor-client`, `@re-cinq/floor-station` and `@re-cinq/floor-pipeline`.** The last three were `@floor/assembly-lines`, `@floor/station` and `@floor/pipeline`. re:cinq publishes under `@re-cinq`, and holds no `@floor` on npm. The packages that are not published keep `@floor`. They are licensed Apache-2.0, as every package re:cinq publishes is.

**npm is published without a token, directly.** Trusted Publishing trades the workflow's OIDC token for a credential, so the repository holds no npm secret. The versions were staged at first, each waiting for a maintainer's 2FA before anyone could install it. That hand was the one step of a release that was not automatic. The brake now sits in front of the tag instead: the tagged commit must be on `main`, and `main` takes a pull request (2026-09-30). The first version of each package is published by hand, since a trusted publisher is registered on a package that exists.

**`latest` is main's.** A release publishes `1.2.3` and `1.2` and leaves the image `latest` where `main` put it. A release of an older commit would otherwise move it backwards.

**The chart's `version` is set as a string.** A short SHA of seven digits is a number to `helm --set`, and one such as `1234e56` is a number with an exponent.

**An agent pod is let through to the node's DNS cache.** The policy allowed the cluster's DNS pods and the internet, and excluded link-local to keep a pod away from the cloud's metadata endpoint. Where NodeLocal DNSCache runs, which is every GKE cluster, a pod asks a link-local address on its own node and so resolved nothing. The first agent in a real cluster could not look up the floor's own address. lore's own policy had the rule. The subsystem's vendored one, which this was copied from, does not.

**The chart is walked, not only rendered.** `check-chart.sh` renders the chart and reads what came out. `walk-chart.sh` installs it in minikube and runs an agent through it. The first walk found what no rendering shows. An agent's pod is the controller's, so the chart's pull secret does not reach it, and an install that does not name the model's secret key leaves the pod waiting for a key that is not there.

## The client, and the wire it reads

**The wire is one declaration, in `@re-cinq/floor-contracts`.** The store instantiates it, the api annotates its handlers with it, and the client reads it back. Four hand-rolled clients had written the same shapes out themselves and the copies had already drifted. One omitted a git need's `access`, another a visit's `iteration`, and the rename a route does on the way out was named on neither side. The root of it was one missing return type on `briefResponse`. Annotating it made the wire a fact the compiler checks.

**A type is a wire type only if it is already valid JSON-after-parse.** No `Date`, no `Buffer`. A row the store keeps has `finishedAt: Date` and the same row on the wire has a string, so a row is declared once, parameterised on its timestamp, and read two ways: `Run` is `RunFields<Date>` and `RunView` is `RunFields<string>`. The `*View` name carries the difference, and `apps/api/src/wire-contract.test-d.ts` proves the two sides agree, the live socket's frames included.

**Validate across a trust boundary you do not own; annotate across one you do.** The floor validates what a git credential provider answers, because that is somebody else's service. The client casts, in one function, because a floor talking to itself is checked at the source. Validating in the client would find the same drift later and worse, as a throw in someone else's pod, and would cost every station author a dependency.

**A status that carries a decision is in the return type.** Absence is null, an empty queue is an empty list, and a brief answers `brief`, `reported` or `absent`, because a claim loop does something different for each. A station used to read the last two both as null and could not tell them apart, while the cluster agent threw on both and retried a settled visit until its event died.

**A visit client is built for one visit and takes an id in no method.** The floor refuses a visit token that reaches for another visit. Binding the id at construction refuses it a step earlier, where it cannot be written.

**A station may refuse to read silence as success, by `result_required`.** An agent that printed no `LORE_NODE_RESULT` line and no `REVIEW_RESULT` verdict was read as `success`. That was wrong twice in real runs: a Gemini CLI that exited 0 after reading one file, 35 output tokens in, and review agents cut off in the middle of their verdict JSON. Each next station ran on nothing. The missing-files guard catches neither when the station declares no file by path.

A flag on the station was chosen over failing every silent agent, because a prompt that never asks for a marker, as many do not, would then fail on every visit. A `REVIEW_RESULT` verdict counts as speaking, so a review prompt that ends on `REVIEW_RESULT: APPROVED` keeps working. The word `REVIEW_RESULT:` with no verdict after it does not, which is what a review cut off there looks like. The verdict says what the agent spoke with, `marker`, `review` or `nothing`, in place of a `spoken` boolean that could only tell the first from the rest.

## Fan-out and join

**A fan-out region folds into one visit of its body.** The walk kernel keeps one cursor, and a run can now have several visits of one node open at once. The kernel does not teach every rule about branches. It folds a finished region's branch visits into a single visit of the body, `success` or `failed`, and replays as before, so routing, the join edge and `iteration_max` are unchanged. Only the new `launch-many` step knows about branches. It starts every branch at once, and starts the ones a crash left unstarted.

**The list is a value; branch results are values or files.** A source's list rides in its report like any produced value, so the store needs no new channel to count branches, and a body reaches heavy content through the bag by entry. A join collects what the branches produced in branch order: a value as it is, a file as its text, read from the blob store when the join opens. An agent branch hands back a file far more easily than a value, which has to ride inside its one-line result marker.

**A failed branch fails the region after the rest have finished.** Cancelling siblings loses work that already cost, and collecting partial results lets a join run on a lie. The line decides what a failed region means through the edges out of the body.

**Reports take the run's lock before the next step.** Without it two branches reporting together could each see the other still open and nobody would launch the join.

**Not done:**

- A start by hand of a fan-out body opens an ordinary visit and restarts the walk there.
- An outside event that answers a waiting node answers one open visit of a node, not a chosen branch.
- The live feed shows branches as visits of one node.
- There is no cap on the length of a list.
- Every report takes the run's lock, fan-out or not. That is one extra round trip a report, which a check on the line's nodes would save.
- The lock key is a 32-bit hash of the run id, so two runs can share one, which only makes them wait for each other.

## One recipe per settings, in each cluster

**The cluster agent makes a recipe once and an Agent per visit.** It used to make an AgentDefinition, a Station and an Agent for every visit, because the subsystem's AgentDefinition held the visit's repos, conversation and sinks, so a shared one would have been one visit stale. ai-agent-subsystem v0.15.0 lets an Agent carry those over its recipe (re-cinq/ai-agent-subsystem#335). The AgentDefinition and Station now hold only the visit's settings and are named after their hash. `kubectl get agentdefinitions` lists what runs, one row per agent version and repository variant, instead of one per visit.

**Named after the merged settings, not the version hash.** A visit's settings are the version merged with its repository's variant, so two repositories can run two recipes of one version. The visit's `agentDefinitionHash` still names the version.

**A sweep, not an owner, removes a recipe.** Many Agents share one, so no single abort may delete it. The sweep runs inside the claim loop, after a tick's dispatches, so it never removes a recipe a dispatch is about to use, and it spares a recipe younger than ten minutes.

**Not done:** the visit records no name of the recipe it ran. Its Agent's `agents.re-cinq.com/agent-definition` label says it while the Agent lives.

## Collections, and the website

- A **collection** is a folder of line folders, each holding `pipeline.yaml` and `agents/<agent>.md`. Its parser, its layout rules and its lint were lore's, where it is called a pack. They moved into `@re-cinq/floor-pipeline` so that the floor owns the format it documents. Fetching a collection from a git host and applying it to a floor stayed in lore.
- A line folder may sit one level down, in a group folder, so that a collection can keep the lines its host ships apart from its own. The group is only a place on disk and is in no name. A line's id is unique in the whole collection, and lines are read and applied in the order of their names, so moving a line into a group changes nothing on the floor.
- `floor-collection.yaml` may list the group folders in order, as `groups`. A line or an agent held in several listed groups is read from the group listed last, and the earlier files are left out without a refusal, because the list is the author's own statement. A duplicate the list does not settle is still refused with `<name> is already set by <path>`. Overriding a host's line by copying its folder must not depend on the alphabet.
- A line folder holds its line in `assembly-line.yaml`. The file was `pipeline.yaml`, and that name is still read, so that a collection written before the rename keeps loading. A folder with both is refused. The website and every message name the one it is now.
- `floor-pipeline lint <dir>` needs no floor. It cannot run the floor's own `validateLine`, which reads stations a floor holds. A collection that passes lint can still be refused when it is put.
- **The keys of a line, a station, an agent definition and a schedule are listed once, in `@re-cinq/floor-pipeline`.** They were the API's own zod schemas, private, so lint kept a looser list of its own and passed `optional: true` on a produce, which the floor then dropped without a word. The schemas moved to `definition-schemas.ts` and are built twice from the one list: the API's drops an unknown key as before, and lint's closed one names it, as `unknown-key`. The floor still does not refuse such a body: refusing would fail every client that sends an extra key today, and that was not worth it for a fix lint can make alone.
- `floor-pipeline apply <dir>` puts a collection to a floor with no host: agents first, then each line. It keeps the repository variants the floor holds for an agent, and takes nothing away when a file leaves the collection.
- An agent file's frontmatter is strict. A key that is a host's own, such as lore's `execution_mode`, is named with `--host-key` and is not the floor's to read.
- The website's field tables and JSON Schema files are generated from the zod schemas by `packages/docs-reference`, from each field's `.describe()`. `npm run docs:check` fails when a page is behind the code.

## The Claude Code plugin

- The skills for writing a collection ship as one Claude Code plugin, `plugins/floor`, listed by the marketplace file `.claude-plugin/marketplace.json` in this repository. A collection's author works in their own repository, so skills under this one's `.claude/skills` would reach nobody who needs them. The plugin lives here, not in a repository of its own, so that a skill changes in the pull request that changes the format it describes.
- The plugin manifest carries no `version`. Claude Code then takes the commit as the version, so a push to `main` is the update, and the release scripts know nothing of the plugin.
- A skill edits the collection's files and never calls the floor's API. The files are what a person reviews and what `apply` puts, and a skill that wrote to a floor would leave the two apart. Applying is one job of the `collection` skill, and only when asked.
- A skill holds no copy of the format. It names the pages of the website it must read and fetches them before it writes, so a change to a specification reaches every installed skill without a new version of it. The cost is that a skill needs the network, and that the site describes `main` while a person's `floor-pipeline` may be older. Every skill is told that lint decides.
- `scripts/check-skill-links.mjs` fails when a skill names a page the website does not have. The website's own link check reads only the website.
- `claude plugin validate .` checks the marketplace file and the plugin manifest. It is run by hand before a change to either, because CI would have to install Claude Code to run it, and the lint job installs nothing from outside the lockfile. It warns that the plugin has no version, which is the choice above.
- Starting and reading an assembly run from a skill is **not built yet**.

## The graph

**The graph left ELK's routing for snaking bands and its own grid router.** On lore's code-review line (12 stations, 28 lines) the ELK snake drew 36 to 53 crossings and 68 to 102 useless turns. The metro layout draws 3, 3 and 5 crossings in a square, 2:1 and 4:1 box, with 2 useless turns each and every main hop straight, in about 1 to 1.5 s. The cards keep the sizes they had under ELK, rounded up to the 24 px grid.

**A line meets a card at any border point, not at fixed ports.** The middle is preferred.

**The view a graph opens with never goes below scale 0.8.** A bigger drawing starts at the box's edge and pans, because cards below that scale stop reading. The Fit button and the `0` key are the way out: they show the whole drawing, down to the zoom's lower limit of 0.1, and the view keeps following the whole drawing until the person moves it. With the floor on the button too, pressing Fit on a large drawing changed nothing.

**The ELK layout is deleted, and the package does not depend on `elkjs`.** It stayed at first as the fallback for a line the metro layout refuses, on the grounds that a drawing with more crossings beats a blank canvas. Two layouts were more to keep true than the fallback was worth, so the metro layout is the only one. When it refuses a line, the view ends with no layout and draws nothing, so such a line never shows the previous line's drawing as if it were current. The exit dots went with it: only ELK's graph had them.

**Every band holds at least two main stations, except the last when the count is odd.** Forbidding the lone last card was tried: a tall box then gets too few bands to be taller than wide.

**Each line's search builds its own step-cost table.** Keeping one table across a routing pass was tried and dropped: no fixture got faster, because the search itself is the cost, not the table. The search's other per-grid tables are allocated per line for the same reason, until a profile of a real line says otherwise.

**Two rules pinned in the geometry test were confirmed on 2026-12-04.** Two lines ending at one port of a station may merge into it when its borders have no room at 24 px (feature-planning's Done). A main-line drop that leaves a compact stop goes round the stop's title.

**The SVG is written as a string from the shared drawing model, and not by server-rendering the React view.** The view imports CSS modules only a bundler resolves and takes its colours from the host page. A parity test against the React view fails when the two draw a line differently ([validated by `line-svg.parity.test.tsx:87`](../packages/graph/src/svg/line-svg.parity.test.tsx#L87), [and `line-svg.parity.test.tsx:93`](../packages/graph/src/svg/line-svg.parity.test.tsx#L93), [and `line-svg.parity.test.tsx:111`](../packages/graph/src/svg/line-svg.parity.test.tsx#L111), [and `line-svg.parity.test.tsx:133`](../packages/graph/src/svg/line-svg.parity.test.tsx#L133)). The graph package's relative imports carry `.js` so plain Node can load the `/svg` subpath ([validated by `cli-svg.test.ts:23`](../packages/pipeline/src/cli-svg.test.ts#L23)), and React became an optional peer so the CLI does not install it.

**The graph's tokens moved from Studio's theme into `graph-theme.css` in the graph package.** Studio's view and the SVG read one file. They are the lore family's values, because Studio always renders that family, so Studio's lore blocks no longer define them and Studio renders the same as before ([validated by `graph-theme.test.ts:39`](../packages/graph/src/graph-theme.test.ts#L39), [and `graph-theme.test.ts:48`](../packages/graph/src/graph-theme.test.ts#L48), [and `graph-theme.test.ts:61`](../packages/graph/src/graph-theme.test.ts#L61)).

**The graph has one look, the lore family's, and ships its font.** The stylesheet's rules gated on the lore family became its defaults, because Studio always renders that family and its computed styles did not change ([validated by `graph-theme.test.ts:88`](../packages/graph/src/graph-theme.test.ts#L88)). IBM Plex Sans moved from Studio into the graph package, and every SVG embeds weights 400 to 700 as woff2, so it renders as Studio does in any viewer, at about 125 KB a file ([validated by `line-svg.test.ts:186`](../packages/graph/src/svg/line-svg.test.ts#L186)).

**The SVG comes in a light and a dark form, chosen with `--color-scheme`.** One explicit file per scheme works in any viewer and pairs with `<picture>`. A single file that switched on `prefers-color-scheme` would follow the operating system and not a site's own theme setting ([validated by `line-svg.test.ts:193`](../packages/graph/src/svg/line-svg.test.ts#L193), [and `svg-command-given.test.ts:41`](../packages/pipeline/src/svg-command-given.test.ts#L41), [and `svg-command.test.ts:119`](../packages/pipeline/src/svg-command.test.ts#L119)).

## Agents on a developer's machine

**An agent visit may run as a CLI on the host, behind the same claim loop.** Decided 2026-12-04, beside the 2026-09-27 call that a dev machine runs minikube: the pod path stays the one that matches production, and `FLOOR_AGENTS=local` is the quick one. The loop does not know which it has: it hands each visit to an `AgentLauncher`, and the local one reports through the visit's sink exactly as a pod's supervisor does, so the floor's report path stays single.

**The local launcher links a git need to a checkout the developer names and never clones.** The agent works in the checkout as it is, with the host's own `git` and `gh`, and the need's `ref` is not applied. A repository with no checkout fails the visit at init. Cloning was left out: a developer tries a line on the work already on their machine, and a clone would hide it.

**The local agents register as a cluster of their own, `local` unless set.** The floor then routes to them by `cluster:<id>` like any other cluster, and nothing in the floor knows they are not Kubernetes. They hold no recipes, so a changed agent definition has nothing to push.

**The private packages stay private, and Studio bundles them.** Decided 2026-12-05 over publishing them: `@floor/agent-runner`, `@floor/api` and `@floor/store` are bundled into Studio's build, the published Studio carries no `@floor/*` dependency, and `scripts/check-pack-list.mjs` refuses a public package that depends on or imports a private one. What the bundled code imports from npm (`@hapi/hapi`, `@hapi/boom`, `cron-parser`, `pg`) becomes Studio's own dependency. `pg` is installed and never connected to: the store's entry imports it, and the embedded floor Studio ships runs on the in-memory stores.

## Test databases

**Each vitest worker of the store and api suites gets a database of its own, and the name carries a hash of the host.** Decided 2026-12-08 (#308). The run that created a database drops it at its end, and the next run on the same host drops those whose vitest process is gone, so a crash leaves them only until then. The host part keeps one machine from dropping the live databases of another machine's run that happens to share a pid. The cost: a database left by a host that never runs again, such as a CI runner, stays on that server. CI runs its own throwaway Postgres, so only a shared developer server could collect them, and they can be dropped by hand.

## Studio on the embedded floor

**Studio runs test runs on the real floor, embedded, not on a copy.** Decided 2026-12-04: `floor-studio` starts `apps/api` on the in-memory stores with a snapshot in `.floor-studio/floor-state.json`, and the local agents beside it. It is the default since 2026-12-08; `--embedded-floor` is still accepted and changes nothing. Studio's own test floor and run engine are being deleted.

**A start or a replay the floor joins is refused.** Decided 2026-12-08 over answering the open run: when an open run already holds the subject, the floor's start joins it, and Studio used to make a second run folder, overwrite the run's picks and leak a watch. It now answers `line <id> already has an open run <run> for <subject>` and keeps no folder.

**The floor records each worker tag's last claim.** Decided 2026-12-08 over a Studio-only hook and over showing only a visit's claimer: every valid `POST /events/claim` stamps its tags, even one that finds nothing, in `worker_claims`, and `GET /workers` serves them. A deployed floor shows the same, and the in-memory floor forgets them on restart. Studio calls a worker connected when its tag was claimed in the last 10 s.

**A floor visit shows a readable label, its UUID stays its id.** Decided 2026-12-08 over showing the UUID or the node and order: Studio labels a floor run's visits like the old engine's ids (`002-review-1`: position, node, iteration), continuing after a replay's copied visits. Requests and curl keep using the floor's visit id, which ends the Inspector's meta line.

**A local agent's cost comes through the floor, not from Studio's own parsing.** Decided 2026-12-08 over leaving it unstated: the local launcher already posts the CLI's result line to the visit's sink, and the floor stores it as an `llm_call`. The visit list now answers each visit's cost, and Studio shows it. An agent that states no duration shows none; Studio does not count it from the visit's times.

**Studio remembers the runs it started, beside the floor's snapshot.** The floor's run records hold no run folder, permission or checkouts, so Studio writes them to `studio-run.json` in the run folder and indexes the run in `.floor-studio/runs.json`. On start it follows every remembered run the floor still has. A broken entry is warned about and skipped; a failed write warns and never refuses the start.

**Studio's own engine is gone; runs from before stay readable, not replayable.** Every run goes through the embedded floor, and a Studio that serves no floor refuses a start. A run the old engine wrote (`run.json`, `timeline.jsonl`, `visits/`) is still listed and read, but a replay needs the floor's own run, so Run again from here on one is refused and names the line to start again. Converting old runs into floor runs was not worth it for a local test tool.

**A worker's curl posts with the service token.** The plan asked for a visit token from the brief for a human visit's curl; the service token already reports any visit, so Event JSON and curl use it for every visit.

**A worker's claim and a dead-letter are journal entries.** Decided 2026-12-09 over Studio listening to the floor-wide feed: claiming a run's `station_run.dispatch` journals `visit_claimed`, and dead-lettering it journals `visit_gave_up` (claimed or not), so every viewer of the run, Studio's or the deployed floor's, sees them live through the run feed. Postgres writes them by trigger, the memory store by a hook on its event queue; a dispatch whose run does not exist journals nothing.

**A custom agent launcher is registered per vendor, in code.** Decided 2026-12-09 over a launcher module named in `floor-collection.yaml` (code run from the collection folder on start) and over exporting the floor and agents to compose by hand: `runStudio({ dir, launchers: { gemini: myLauncher } })` starts what `npx floor-studio` starts, and `LaunchersByVendor` sends each agent visit to the launcher of its model's vendor, else to the local CLI. Every `AgentLauncher` has a `name`, which Studio shows as who answers a station; a key that is not a vendor is refused before anything starts.

**Studio's start puts only the started line and its agents.** The collection reader leaves `${VAR}` as written, so one other line's agent (an `mcp_servers` url still `${LORE_MCP_URL}`) is refused by the floor and would block every start. A start applies the started line's pipeline and the agents its stations name, and nothing else. A replay does the same.

**Studio's start fills `${NAME}` from its own environment.** A pack such as lore's names `skills_source: ${LORE_SKILLS_URL}`, and the floor refuses a url left as written, so no line with such an agent could run in Studio. A start and a replay fill each name from `process.env`, the way `floor-pipeline apply` does; a name left unset stays as written, so the floor's refusal names the field. The page still shows settings as the files write them.

**Studio expands `~` on the backend, where a path enters.** Decided 2026-12-10 over expanding in the page: the backend knows the home folder of the user it runs as, and expanding once where the path comes in means every check and later read sees the same path.

**A repository's version of a line is a definition of its own kind.** Decided 2026-12-11 (floor#234). A line can hold a version for one repository: a `repo_line` definition under the id `<line>@<repository>`, with the repository in the form `canonicalRepo` gives. A `variants` map inside `LineBody` was rejected: it would put one repository's edit into the hash of every other repository's line, and a run's `line_hash` would no longer name what it ran. As its own kind it needs no migration, and versions, hashes, archiving and the memory catalog work as they do for any definition. A start with no `lineHash` runs the repository's version when it has one that is not archived, and the floor-wide line otherwise. `start.on` and schedules are read from the floor-wide line alone, so a repository's version changes what runs and never what starts it. A run is on its repository's version when its `line_hash` is a version of `repo_line` `<line_id>@<repo>`; the API derives that as `lineScope` instead of storing it. The floor-wide line must exist, and not be archived, for a repository's version to be put. Archiving a repository's version is refused while that repository has open runs on it; the runs of a version already archived keep reading it. Stations and agent definitions stay floor-wide. A repository's version replaces a line that exists: once the floor-wide line is archived a start for that repository is refused like any other, though its version is still stored.

**Experiments run one station alone, in Studio, and the floor is unchanged.** Decided 2026-12-11 over whole-line runs, which are harder to keep, reproduce and trust: an experiment gives a station fixed inputs, so no other station runs. A run-level model override on the floor was considered for whole-line runs, and is not needed:
- **On this machine,** the model is an override on Studio's single-station run.
- **On a cluster,** Studio applies a one-node line and an agent copy for each model.
- **What is kept.** Results are JSON in the pack's `experiments/<id>/`, kept for every experiment and stored under the station's version. See [experiments.md](experiments.md).

**The sink waits for the subsystem's fallback run instead of ending the visit on the first CLI failure.** Decided 2026-12-11. The ai-agent-subsystem restarts a visit's agent once on the definition's `modelFallback` when the agent CLI fails, and the sink used to end the visit on that first failed `agent` event, so the second run's work was thrown away. The sink now tells a CLI failure by exit code, 1 to 127 except 124 (the deadline), on the `agent` phase, together with the definition naming a `modelFallback`; an init failure, a timeout, a kill (137 and up) and a definition with no fallback still end the visit at once. It waits once, marked by a `fallback` record (`{model, fallback, exitCode}`) that only the sink writes: with the record in place the next end is final, so a second failure reports as failed with its own exit code and a third run is never waited for. The visit's deadline moves to the moment of the failure plus `timeoutMinutes`, because the second Job gets a fresh deadline in kube, and the floor's sweep would otherwise fail the visit as a timeout while the fallback run is still working. Moving it is `RunStore.extendDeadline`, which touches only a visit still open.

**Only `codex` lists models, so `claude` and `gemini` add no `cli` rows.** Decided 2026-12-12 (floor#373). `codex debug models` prints `{ "models": [{ "slug", "visibility" }] }`, and Studio takes each slug whose visibility is `list`; `claude` and `gemini` have no command that lists models. Their models come from the agent files, their price lists and earlier experiments ([validated by builds models.list from cli, agent, prices, and readable experiments, sorted by vendor and model with availability and efforts](../packages/studio/src/backend/models-list.acceptance.test.ts#L80)). The call gets 10 s ([validated by gives up on a codex debug models that never ends after 10 s and adds no cli row](../packages/studio/src/backend/models-list-request.test.ts#L79)), and a failure or other output adds nothing ([validated by adds no cli row when codex debug models exits 0 but prints text that is not JSON](../packages/studio/src/backend/models-list-request.test.ts#L66)).

**A Codex cell runs in a Codex home of its own.** Decided 2026-12-12. Codex reads `AGENTS.md` and the skills in `~/.codex` in every run, and no flag leaves them out (`--ignore-user-config` and `project_doc_max_bytes=0` did not), so a first real cell answered in the manner of its owner's instructions. Each cell sets `CODEX_HOME` to a folder holding a link to the person's `auth.json` and nothing else ([validated by gives codex a home with the login of $from and none of the person's instructions](../packages/studio/src/backend/experiment-run-cell-request.test.ts#L348)). A login kept in the system's keyring is not found there, and the cell ends as an error with what Codex reports. The Run tab and the local agents keep the person's home.

**The ranking is loop-bench's formula, ported.** Decided 2026-12-13 (floor#382). `summaryOf` in `packages/pipeline` ports `~/workspace/loop-bench/src/core/ranking.ts` instead of importing it, so Floor has no dependency on a repository outside it and the formula can change here alone. A cell works when it is done and no score that ran said no (acceptance, a check or setup, `outcome_matches`); a score that could not be read neither helps nor hurts, because a broken scorer is not the model's failure. `error` cells are not results of the model (rate limits, a killed agent), so they are shown but never counted ([validated by weights tasks equally in success_rate, evaluates working-cell score rules, and falls back to success_rate without judge](../packages/pipeline/src/experiment-summary.acceptance.test.ts#L167), [validated by excludes unpriced arms from priced cost bounds, ranks few and zero-working arms after working full arms, and ignores error cells](../packages/pipeline/src/experiment-summary.acceptance.test.ts#L206), [validated by counts a cell whose checks setup failed as not working, though it ran no check](../packages/pipeline/src/experiment-summary.acceptance.test.ts#L303)).

**A cluster agent copy carries one fixed push paragraph, and the station version ignores it.** Decided 2026-12-13 (floor#386). The copy of an agent that a cluster cell applies ends its prompt with `When you are done, commit all your work and push it to the branch named in the need experiment_branch. Push nothing else.` The station version is worked out from the pack's own files, so a local cell and a cluster cell of one station are the same version and their results rank together; the paragraph is hashed in `prompt_sha256` only ([validated by writes the arm model, effort, cluster tag, and push paragraph onto the agent copy while keeping the pack file and station version unchanged](../packages/studio/src/backend/experiment-run-cell-cluster.acceptance.test.ts#L138)).

**An agent's secrets come from a Secret of its repository, which the floor names.** Decided 2026-12-15. `config.secrets` gives the agent environment variables read from `agent-secrets-<owner>-<name>-<hash>` in the agents' namespace, by `secretKeyRef`, which the kubelet resolves: no value passes through the floor or the cluster agent, and neither gains a permission. The floor derives the name from the run's repository and puts it in the brief (`repositorySecret`), so an agent file, which anyone who can merge to a repository can change, cannot name the Secret of another repository or `agent-secrets`. One shared Secret was the alternative, and any repository's agent file could then have read every key in it. Copying values from a namespace of their own into `agent-secrets` for each visit was the other: it needs the cluster agent to read every Secret there and grows a Secret that has a size limit. The hash is in the name because owner and name alone are not unique once they are made a Kubernetes name. The secrets ride on the visit's Agent, so a recipe stays shared by repositories. Where the secrets come from is a seam in the cluster agent, `SecretsProvider`: it answers a Secret and a key for each, never a value. The Kubernetes one answers the repository's Secret as it is; one for another store would write such a Secret first. A cluster that would read the key from `agent-secrets` instead refuses the visit: the cluster agent dispatches one that names secrets only where the subsystem says it is v0.23.0 or later, and creates its Agent with strict field validation, so CRDs without the `secret` field cannot drop it. Failing the visit is the price of never reading another repository's, or the floor's own, keys by default.

**A repository's secrets are changed through the floor, sealed for the cluster.** Decided 2026-12-17. Making a repository's Secret took `kubectl` and a name only the floor could work out, which is no way to hand a team a token. A person now sets a key through the floor's API (`/repository-secrets`), and the cluster agent writes it. Four calls shaped it:
- **The value is sealed for the cluster agent, not stored.** The floor never calls a cluster, so a change has to wait in Postgres for the agent to ask. Stored readable, every secret of every repository would sit in the floor's database and its backups. Each agent makes an X25519 key pair at start, keeps the private half in memory and reports the public half; the api seals for it and stores only that. A key pair kept across restarts was rejected: it would need a place to live, and the cost of not having one is setting a secret again when the agent restarted in the seconds between the set and the write.
- **The cluster agent writes Secrets and reads none.** A first version gave it `get` and `list` on the Secrets of the agents' namespace, to report their keys. On an install where the agents share a namespace with the api (Lore's), that would have let a compromised agent read the database password and the service token. So the Role grants `create` and `patch` alone, the agent sets a key with a merge patch that names nothing else, and the floor keeps its own record of the keys it set. What that costs: the floor does not see a key changed in the cluster by hand.
- **The API server, not the Role, says which Secrets.** A Role cannot grant `create` by a name pattern, so `create` and `patch` reach every Secret of the namespace. The chart installs a `ValidatingAdmissionPolicy` for the agent's service account: it may write `agent-secrets`, and a Secret named `agent-secrets-<...>` carrying the label `app.kubernetes.io/managed-by: floor`, which it puts on the ones it makes, and only of type Opaque, so it cannot have the cluster mint a service account's token into one. The policy is bound to the agents' namespace alone, so a fault in it cannot hold up a write elsewhere. It needs Kubernetes 1.30 and an installer allowed to make cluster-scoped objects; an install without either sets `clusterAgent.manageRepositorySecrets: false` and makes the Secrets itself, as before.
- **A Secret the floor did not make is never written.** A team that syncs its Secrets from a vault would otherwise have two writers of one Secret. The same policy refuses the write, since such a Secret does not carry the label, and the change settles as failed saying so.
"No Kubernetes client in the core" holds: the api queues, and only the cluster agent touches the cluster.

**The chart names the subsystem's release, and an agent CLI version only when the install chose one.** Decided 2026-12-17. The chart bundled the subsystem's controller without the `agent-subsystem-versions` ConfigMap the subsystem's own chart publishes, so the cluster agent of such an install reported no subsystem and refused every visit that names a secret. It now writes the ConfigMap, from `subsystem.version` and `subsystem.cli.*` ([validated by the subsystem's release is named in agent-subsystem-versions, and no agent CLI version by default](../scripts/check-chart.sh#L232), [validated by an agent CLI version reaches agent-subsystem-versions, and only the ones set](../scripts/check-chart.sh#L247)). The CLI versions have no default here: the chart deploys many releases of the subsystem, each tested with CLI versions of its own, and one list of defaults would be wrong for all but one of them. What that costs: `/version` lists no CLI version for such a cluster until one is set ([validated by reads version 0.24.0 and no CLI out of a ConfigMap that names the release alone](../apps/cluster-agent/src/kube/subsystem-versions.test.ts#L28)).

## Known and accepted, for now

- A start for a repository whose name holds an `@` can read as the repository version of another line (`a@b` of `h/o/r` against `a` of `b@h/o/r`); a line id with an `@` is allowed, and the put of a repository version refuses a name holding one.
- An event that starts a line with no subject starts it twice if its ack is lost after the start. A run has no dedupe key.
- A start by hand whose ack is lost after the run it reopened has settled again reopens it a second time.
- A pod killed from outside posts nothing, and its visit fails at its deadline.
- The network policy for agent pods is rendered, installed and selects the pods, and has never been seen to bind, because minikube's default network plugin enforces none.
- A pod that printed no `LORE_NODE_RESULT` line and wrote none of the files its station declares by path fails its visit, naming the files, whatever exit code its supervisor reported. Read as success, the next node failed on a need nobody could fill, and the run died where nothing was wrong (lore's run bce29270, a Gemini pod that ended nine seconds in). A pod that spoke a marker is believed, so a line that treats a missing file as a retry keeps working.

**The local agents run Gemini models with the host's `gemini` CLI.** Decided 2026-12-10: 20 of lore's 35 agents name a Gemini model, and Studio's Start screen said they ran on this machine while the runner had no command for them, so each visit failed and retried until given up. The command copies the pod's (agentcore's `gemini/agent.d`) except its bypass policy file, which the pod writes and a host does not have: `--yolo` alone stands for bypass here. Studio's transcript reads Gemini's lines like Claude's: its init, its words (pieces joined), each tool call with its answer, and the result with duration, tokens and tool calls and no cost. It reads Codex's lines too, and a line of a kind it does not know shows as an event row.
