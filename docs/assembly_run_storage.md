# Assembly run storage

The one object through which an assembly run's state is read and changed. Stations never see the tables. They see a brief going in and post a report coming out, and the store turns those into rows.

Lore's `pipeline.assembly_runs` and `pipeline.station_runs` map onto these tables column by column, and the mapping is at the end. The names that mean the same thing are kept.

## The rule

```
run state  =  (line id, line hash)  +  start items  +  ordered visits
```

The assembly line reference and the start items are written once, at start. Everything after is a visit, append-only. Whether a run is open, its current node and its bag are derived by replaying the visits. Nothing is stored twice. Where an index needs a value from inside a visit's JSON, Postgres computes it as a generated column.

**Visits are the truth, events are how they change.** Every change arrives as an event, the loop applies it through the store, and the store writes a visit. If the two disagree the visits win.

Each visit records the station hash and agent definition hash it resolved to at open, so "what did this run execute" is answered by the visits. Stations and agent definitions evolve independently of assembly lines. A station says what work is done, and an agent definition says how the model is configured to do it. They are separate so that one prompt fix does not make a new version of every station and assembly line that uses it. Lore's per-repo overrides (project row, then org default, per field) are a variant.

## The station contract

This is all a station author sees. Two shapes and one function.

```ts
interface Brief {
  visitId: string;
  runId: string;                   // the assembly run this visit belongs to
  lineId: string;                  // the assembly line that run walks
  nodeId: string;                  // the node of that line this visit is a pass at
  needs: Record<string, string>;   // name -> the value, or a URL to fetch, per the declared kind
  iteration: number;
}

interface Report {
  outcome: string;                      // one of the outcomes the station declared
  produced?: Record<string, string>;    // name -> the value, or the blob hash
  sessionRef?: string;                  // blob hash of the conversation archive
  error?: string;
}

type Handle = (brief: Brief) => Promise<Report>;
```

A service station that starts a run of another line does it as its visit, with `tools.start(lineId, { repo, startItems })`. The floor then knows which run started the new one (see "Starting a run").

A station is told which run it works for. `runId` is what to key on when something must outlive the visit. A claim stored under the run is found again by a retried visit, where one stored under `visitId` is not. It is also what a link to the run is made of, and what an operator searches a log by.

One assembly line may visit one station at two nodes, and a loop visits one node again. So state that belongs to a node and not to the whole run is keyed on `runId` and `nodeId` together. An agent station gets the three as prompt parameters, `{run_id}`, `{line_id}` and `{node_id}`. A value need of the same name wins over them.

`cancelled` is an outcome no station can report. Only the store writes it. A report is retried by its sender until the deadline, which is safe because writing it is a compare-and-set and an equal replay is a no-op.

A station version declares, by name only, what it needs and produces:

```yaml
name: implement
kind: agent                            # agent | service | human
agent_definition: implementer          # agent kind only
conversation: new                      # agent kind only: new | continue
outcomes: [success, failed]            # required, at least one; a reviewing station adds changes_requested
must_change: true                      # a success with no diff on the branch is a failure
needs:
  - { name: workspace, kind: git,   path: repo, access: write }
  - { name: spec,      kind: file,  path: spec.md }
  - { name: findings,  kind: file,  path: findings.json, optional: true }
produces:
  - { name: patch,     kind: file,  path: out/patch.diff }
  - { name: pr_number, kind: value }
```

`path` is relative to the pod's workspace, `/workspace`, and is read only for the agent kind. An agent's prompt is told where each one is. Besides every value need under its own name, it gets `{<name>_path}` for every file need, git need and file the station produces, as a full path. A prompt that names a bare `note.md` is wrong whenever no repo is cloned, because the agent's working directory is then `/`.

The bag is the only channel between stations and it is write-forward only.

> **Not built yet.** `must_change` is accepted and ignored.

**Conversation.** With `continue`, the previous visit is the latest finished visit of the same node in the same run that did not fail and kept a session. When the station sets `conversation_key` to a bag item name, it is the latest finished visit of that node that did not fail and kept a session, with the same value for that item across runs of the same repo. The store resolves that visit's `sessionRef`.

**Failure context.** Any agent prompt may reference two built-in optional needs, filled from earlier visits of the same node. They are `previous_error` (capped at 2500 characters) and `previous_failures` (up to three).

## The rows

```ts
type Item = { kind: "value" | "file" | "git"; ref: string; by: string; sha?: string };
//   value: ref is the text.   file: ref is the blob hash.
//   git:   ref is "host/owner/name@branch", sha is what the branch pointed at when the item was written.
//   by:    the id of the visit that produced it; the event's name for an item made from `start.args`; "line" for one of the line's files;
//          "fanout" for a fan-out's entry and its collected list. An item the caller passes at start keeps the `by` the caller wrote

interface Run {
  id: string;
  lineId: string; lineHash: string;
  repo: string | null;             // host/owner/name; null for a run that belongs to no repository
  subjectKey: string | null;       // from the argument marked `subject`: "<arg>:<value>"
  startItems: Record<string, Item>;
  outcome: string | null;          // null while open; success | failed | iteration_max | error | cancelled
  createdAt: Date;                 // when the run began: the order of the run list
  finishedAt: Date | null;
}

interface Visit {
  id: string;                      // station_run_id
  runId: string;
  nodeId: string; iteration: number;
  stationHash: string | null;      // null for a marker
  agentDefinitionHash: string | null;
  brief: Brief;                    // frozen at open
  report: Report | null;           // null while open
  worker: string | null;           // who claimed it: pod, service, or person
  requestedBy: string | null;      // the person, when a manual start opened it
  deadline: Date | null;           // null for human
}
```

Derived at read, never stored: whether a run or a visit is open, the bag, the current node, the next transition, every cost.

A run is an audit trail. It has no PUT and no DELETE. It references its assembly line as `(line id, hash)`, and a version is immutable, so the reference is enough. The run list is ordered by `createdAt`, newest first.

A visit's id is what its logs, telemetry, blobs and token key on. Its deadline is also the token's expiry, except that the token of an agent with a model fallback lives `timeoutMinutes` longer, since a fallback moves the deadline by up to that much.

The bag is seeded from `startItems`. Every done visit's `produced` is then merged in visit order, and later wins.

```
bag(run) = fold(startItems, visits.filter(done).map(v => v.report.produced))
```

**A need may ask for a fresh item.** The fold never drops an item, so a need is filled by whatever was last produced under its name, however long ago. A need with `fresh: true` is filled only when the item's `by` is one of the visits from the one at which a person last acted on, that visit included: a human station's visit, or one started by hand. The kernel's `personLastActedAt` gives that visit, the same boundary an edge's `unattended_max` and the node ceiling use. Nothing is stored for it, and the bag itself is unchanged: the rule lives where a visit's needs are resolved.

## Starting a run

Two doors, one `start`.

- **The API** is `POST /assembly-lines/:id/start`.
- **An event.** An assembly line may declare start events. The handler for that event name maps the payload to arguments and calls the same `start`.

A run remembers how it was started: the name of the schedule, for a run a `schedule.<name>.tick` started, and nothing for any other, which a service started. A run that another run started is remembered as started the way that run was, so a schedule's name passes on to every run its runs start. One run starts another in two ways: a service station's visit calls `POST /assembly-lines/:id/start` with the visit's own token (`tools.start` in the station SDK), or a line starts on an internal event of that run, such as `internal.run.settled`. A start made with the service token is a service's, even when a station of a scheduled run makes it. A start that joins an open run leaves that run as it began. The git credential provider is told this with each request (see [decisions.md](decisions.md)).

```yaml
name: code-review
start:
  on: [github.pull_request.opened, github.pull_request.synchronize]
  when: { draft: false }                    # optional: payload fields that must equal these values
  args:                                     # payload -> arguments, the same logic-less templates as prompts
    repo:   "{repository}@{head_ref}"
    pr_url: "{pull_request_url}"
```

`when` compares a field's text form, so `false` in the assembly line matches `false` in the payload. What starts an assembly line (`start.on`, `when` and `args`) is read from its latest floor-wide version alone. The run then runs the repository's own version of the line when its repo has one that is not archived, as a start by `POST` does.

**A run has a repo when its assembly line has a `git` argument, or when whoever starts it names one.** The repo is the one the `git` argument names, else the payload's `repo`, else its `repository`. An event naming none starts a run with no repo, and its `repo` is null. A tick that fans out, a run per Slack channel and an org-wide job are such runs. An assembly line that declares a `git` argument is refused a start without a repo, through either door. A run with no repo picks no repo variant of an agent definition, and its stations have no git credential to ask for, as is already so for a station with no `git` need.

**An assembly line never starts on an internal event of its own runs.** An assembly line declaring `internal.run.settled` would otherwise start again on its own settling, forever. Two assembly lines can still start each other in turn. Nothing stops that.

If an open run in the same repo already holds the subject, `start` returns that run. The runs that have no repo count as one repo of their own. `entry` starts at a node other than the assembly line's entry. The node must exist, and it may not be one that ends a run. A visit opens on neither the exit nor the fail node, so a run cannot begin at one. Naming the assembly line's own entry is always allowed, even on a one-node line whose entry is its exit. A start there settles the run as `success` at once, with `internal.run.started` and `internal.run.settled` and no visit.

An assembly line's `files` (name to blob hash) are seeded into the run's bag at start, each as a `file` item `by: "line"`. An item under the same name from the caller, or from the event that starts the line, wins, and the hash of that file is not looked up. The hash of any other file, when the blobs table does not hold it, refuses the start with 400, naming the file: `file "<name>" names blob "<hash>", which does not exist`.

A start is checked against the assembly line's `args` before anything is written and before the subject join. Every declared arg must be in `startItems` with the same `kind`, and one refusal names every arg that is missing or of another kind. A start item the assembly line does not declare is allowed and kept in the bag. An optional `lineHash` pins the version, and the args checked are that version's. Absent, the start takes the repository's own latest version of the line when `repo` has one that is not archived, and the latest floor-wide version otherwise. A line whose floor-wide version is archived is refused either way, also with a `lineHash` that names a repository's own version. A hash that is not a version of the assembly line refuses the start. Event-started runs pass through the same check.

## Routing: the kernel decides, events carry

Lore's `getNextTransition` stays the sole routing definition and enforces `iteration_max`. It also enforces `unattended_max`, an edge's second count, which starts again when the replay passes a human node's visit. Neither count is stored: both come from replaying the visit rows.

**The walk never opens a visit directly.** On `launch(B, n)` it posts B's start event, and the handler opens the visit. Every node has a start event. It is `node.<id>.start` by default, or any other name for a node a person or an outside system starts.

**Every follow-up event is written in the transaction that caused it.**

| the store writes | and, in the same transaction, the event |
|---|---|
| a run, at start | `internal.run.started`, and the entry node's start event |
| a visit, at open | `station_run.dispatch`, for agent and service kinds |
| a report | the next node's start event, or the settle below |
| a report, when a worker claimed the visit's dispatch | `station_run.abort` for that visit |
| an outcome on the run, at settle | `internal.run.settled` |
| a finished run, reopened by a start by hand | `internal.run.reopened` |
| a cancel, or a fail | `station_run.abort` for each open visit, and `internal.run.settled` |

`station_run.abort` means "let go of this visit". A worker deletes what it holds for it, a pod and its secret keys. It is posted when a visit ends for any reason, not only when it is cut short, because nothing else tells a cluster agent that a pod's visit is over. It carries the dispatch's tags and the tag of the cluster that claimed the dispatch last, since only that cluster holds the pod. After a report, a dispatch nobody claimed gets none, since nothing exists to let go of. A cancel or a fail posts one for each open visit, claimed or not, a human visit's included, and that one carries no tags. A visit that a start by hand closes as `cancelled` gets none. A cancel, or a fail, also drops the run's queued dispatches and node starts that nobody has claimed, and any event posted for the run. It leaves a queued `station_run.reported`, which is written as a late report, a queued abort, and the run's `internal.*` events. A dispatch a worker holds at that moment is not dropped, and may be failed back to the queue and claimed again. The brief of a visit whose run has ended is refused, so such a dispatch is acked and starts nothing, whichever of it and the abort arrives first.

`internal.run.settled` is what everything after a run hangs on, such as a failure notice, a check run, or settling a task in lore. Each is an assembly line that declares it as its start event. The floor has no hooks.

The internal run events say whose run it was with `runId`, `lineId`, `repo`, `subjectKey`, `outcome` and `reason`. They also carry `args`, the run's `value` start items as a flat map of name to value, such as `{ "task_id": "42" }`. File items and repository items are never in it. `internal.run.reopened` adds `requestedBy`, who started the node.

**An assembly line may end its run as failed.** A run settles as `success` when the walk arrives at the assembly line's `exit`, whatever outcome led there. An assembly line that names a `fail` node has a second ending. A walk arriving there settles the run as `failed`, with the reason `AssemblyLine <line>: node "<node>" reported "<outcome>"`, the node being the one whose edge led there. No visit opens on either terminal. That is the only ending an assembly line chooses. `iteration_max` and `error` are the engine's own verdicts, and `cancelled` a person's. The outcome and the reason are on the run and in `internal.run.settled`.

**A run that cannot go on is failed.** When the store refuses to open a node (a required need is not in the bag, its station is gone), the run is settled as `error` with the refusal as its reason. Otherwise it would have nothing open and nothing queued, and wait forever. That holds for the walk's own start alone. A start by hand that the store refuses dead-letters its event with the refusal and leaves the run as it was, since the run waits where it waited before.

**A start from outside closes open human visits first.** The walk posts a start event with an iteration. A person or an outside system posts one without. A start without one is a start by hand, whatever its name. When the node it names has no open visit, the store closes any open human visit of that run as `cancelled`, opens the node at its next iteration, and records who asked. The edge back then opens the human node at its next iteration, which keeps the kernel's replay consistent. A start by hand that names a node with an open visit, of any kind, returns that visit and closes and opens nothing, so a redelivered start by hand finds the visit it already opened.

**A node has one open visit, outside a fan-out.** A start that names an iteration is the walk's own, and the walk posts none while a visit is open. One that arrives anyway for a node whose visit of another iteration is open, such as an event posted with full credentials, is refused as `VisitAlreadyOpen` and its event dead-lettered. It is the one refusal that does not fail the run: the run has a visit open and goes on when that visit reports. Without the guard a second visit opened on the node, a state the walk never makes. The check runs twice. Once before anything is resolved, so that a stray start is refused as this and not for a need it happens to lack, which would fail the run. Once more inside the transaction that inserts the visit, under the run's lock, because two starts for two iterations of one node handled at the same instant both pass the first.

**A start by hand reopens a finished run.** Whatever it settled as, the same transaction clears its `finished_at`, `outcome` and `reason`, closes as `cancelled` every visit its settling left open (a cancel aborts pods and writes no report), posts `internal.run.reopened` with who asked, and opens the node. The walk goes on from there and settles the run again, with a second `internal.run.settled`. Another open run on the same subject refuses it, by that run's id, and nothing changes. A start with an iteration, the walk's own, is still refused on a finished run. The run is named by its id, because a subject finds open runs only. A start by hand that names the exit or the fail node is refused, on an open run and on a finished one, and the run stays as it is.

**An event may answer for a person.** A human node may declare `reports`, which is an event name, an optional `when`, and an outcome. When that event arrives for the run, the store writes the report on the node's open visit. That is how a merged PR or a green CI moves a waiting run on.

**Finding the run.** An event acting on a run carries `runId`, or a `subjectKey` and its `repo`, resolved to the open run holding that subject. A `subjectKey` with no `repo`, or with `repo: null`, names the open run holding that subject among the runs that have no repo. A floor answers `repo: null` for such a run, and takes it back either way. A subject that finds no open run is acked, since the run is not open. A run id that finds no run is a mistake, and the event is dead-lettered.

## Two runs, traced

### A `code-review` run, end to end

A PR is opened on `github.com/re-cinq/lore`. The assembly line is in the [lore-converter README](../packages/lore-converter/README.md#four-of-lores-assembly-lines-converted).

1. Start. GitHub's webhook arrives as `github.pull_request.opened`. The assembly line declares it as a start event, so the handler maps the payload to arguments and starts a run. No open run holds subject `pr_url:…/pull/412`, so the store writes the run row, `internal.run.started` and `node.review.start` in one transaction. A second webhook for the same PR would join this run.

   ```json
   { "repo":   { "kind": "git",   "ref": "github.com/re-cinq/lore@fix/typo", "sha": "9e1f" },
     "pr_url": { "kind": "value", "ref": "https://github.com/re-cinq/lore/pull/412" } }
   ```

2. Open. The loop claims `node.review.start`. The handler resolves the `review` station's latest version, its `reviewer` agent definition with this repo's variant (sonnet instead of gemini), the needs `workspace` and `pr_url` from the bag, and a deadline of queue wait plus 20 minutes. Visit 1 opens with a token.
3. Dispatch. Opening the visit enqueued `station_run.dispatch` tagged `kind:agent`. A cluster agent claims it and creates one `Agent` resource. It carries the repo to clone at `9e1f`, `pr_url` as a parameter, `out/findings.json` as a watched file, and the visit's sink as the output. The ai-agent-subsystem starts the pod.
4. Work. The agent reviews. It writes `out/findings.json` and prints a `REVIEW_RESULT: changes_requested` line. Each model call reaches the sink as it happens and becomes an `llm_call` record.
5. Report. The supervisor uploads the findings file to the blob store and sends the file event, with sha256 F, then the terminal event. The sink parses the verdict and enqueues `station_run.reported`.

   ```json
   { "outcome": "changes_requested",
     "produced": { "review_findings": "F", "review_verdict": "changes_requested" } }
   ```

6. Advance. The handler writes the report on visit 1, then asks the kernel. `review` finished with `changes_requested`, and the edge leads to `post-review`. Visit 2 opens, and a service claims it and posts the review to GitHub. Its edge leads to `done`.
7. Settle. `done` names no station, so it is a marker. Visit 3 opens and reports success in one transaction. The kernel says `finish`. The run is settled with outcome `success`, and `internal.run.settled` is written with it. An assembly line that publishes the GitHub check has its runs start on that event.

Rows at the end:

```
assembly_runs   id=R  line=code-review@L  repo=github.com/re-cinq/lore  subject=pr_url:…/412  outcome=success
station_runs    1  R  review       iter 1  station=S1  agent=A1  report={changes_requested, produced:{review_findings:F, …}}
                2  R  post-review  iter 1  station=S2            report={changes_requested}
                3  R  done         iter 1  (marker)              report={success}
events          github.pull_request.opened · internal.run.started · node.review.start · station_run.dispatch ·
                station_run.reported · node.post-review.start · station_run.dispatch · station_run.reported ·
                node.done.start · internal.run.settled
```

If the agent had crashed, the sink's terminal event is `failed`, the edge `review → review, on failed, iteration_max 1` opens visit `(R, review, 2)`, and a second crash fails the run with outcome `iteration_max`.

### A `feature-planning` run, which waits for people

1. Start with `plan_id` as subject. `node.analyze.start` opens visit 1 of `analyze`. The agent drafts `plan.md` and produces `plan`.
2. Edge to `author`. Visit 1 of `author` opens. It is human kind, so nothing is dispatched. Its `route` names the plan page, which the station's maintainer serves. The run now sits here.
3. A person opens the page, which shows the plan from the bag. They click Validate, and the page posts `manual.plan.validate` with the run id. Because that start comes from outside, the store first closes `author` visit 1 as `cancelled`. Visit 1 of `validate` opens, and an agent checks the plan and reports success with `findings`. Its `always` edge opens `author` visit 2, and the page shows the findings.
4. They click Refine on a section. The page uploads the edited plan and posts `station_run.reported` on `author` visit 2 with `changes_requested`. Edge to `analyze`. Visit 2 of `analyze` opens. Its station has `conversation: continue` keyed on `plan_id`, so the brief carries visit 1's session ref and the agent continues where it left off.
5. Back to `author`, visit 3. They click Approve, which is `success`. Edge to `analyse-specs`, and the run goes on through `write`, `push`, `open-pr` and `mark-ready`, and stops again at `merged`, a human node whose route is the GitHub PR page.
6. Days later the PR merges. GitHub's webhook arrives as `github.pull_request.closed`. The `merged` node declares that event in its `reports`, with `merged: true` meaning `success`. The run is found by its subject, the report is written on the open visit, and the run continues to `decompose`, `issues`, `done`.

Every one of those pauses is a visit with status `open` on a human station. Nothing is parked, resumed or cloned. The run has an open visit until a person or a webhook reports on it.

## Resolution at open

1. **Station.** The node pins a hash, else latest.
2. **Agent definition.** The station's reference, latest version, variant keyed by the run's repo if present, else default.
3. **Needs.** From the bag, via the node's `bind` when names differ.
4. **Conversation and failure context.** From earlier visits, same repo.
5. **Deadline.** `now + queue_wait + timeout`. None for human.

## Dispatch: every worker pulls

Opening a visit for an agent or service station enqueues `station_run.dispatch` with tags. Workers claim by offering tags.

| kind | tags on the event | who claims | what they do |
|---|---|---|---|
| agent | `kind:agent` plus the agent definition's `tags` | a cluster agent offering them | creates one `Agent` resource of the ai-agent-subsystem |
| service | `station:<name>` | the service, through the SDK | runs `handle(brief)` |
| human | not dispatched | | whoever maintains the station shows the brief, the floor serves no page |
| marker | not dispatched | | the store reports `success` at open |

A dispatch nobody has claimed within `queue_wait` (30 minutes) of when a worker first could makes the floor report the visit `failed`, `error: unclaimed`, naming the tags no worker offers. The wait starts when the dispatch is enqueued, or when a hold of its model provider ends. A launch that fails is failed back to the queue and retried with backoff, and a dispatch a worker once claimed is never `unclaimed`.

A page built for a human station shows the needs and offers actions, each posting a report. Refine is `changes_requested` with the edited file produced, and Approve is `success`. A webhook can answer instead, for a page the station's maintainer does not own, like a GitHub PR.

**Provider out of credit.** When an agent visit reports an error that says the model provider is out of credit, the floor sets `not_before` to five minutes from now on every pending agent dispatch (`station_run.dispatch` tagged `kind:agent`), in the same transaction as the report. A dispatch a worker has already claimed is left alone. So is a service station's, and a `not_before` already later than that (a retry's backoff) stays where it is. A burst of such failures therefore holds the queue for five minutes past the last one, not for five minutes each. The gate is the rows' own `not_before`, so a restart does not forget it.

The error is recognised by `packages/store/src/provider-credit.ts`, the one place to add a provider's wording. It matches, case-insensitively, anywhere in the report's `error`:

| provider | wording matched |
|---|---|
| Anthropic API, Claude Code | `credit balance is too low` |
| OpenAI | `exceeded your current quota`, `insufficient_quota` |
| OpenRouter | `insufficient credits` |
| Gemini | `prepayment credits are depleted` |

### The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod

The cluster agent turns a claimed brief into one `Agent` resource:

| in the brief | in the `Agent` resource |
|---|---|
| a `git` need | `resources.repos`: url, ref, a token secret |
| a `file` need | `files`: path, the blob URL, a header secret |
| a `value` need | `parameters`, which fill the prompt's `{placeholders}` |
| a `file` produce | `output.watch`: path, upload to `/blobs`, a header secret |
| anything with a path | `parameters`: `<name>_path`, its full path under `/workspace` |
| a `git` need, again | `parameters`: `git_credential` and `git_credential_url`, for the clone's credential helper |
| the conversation it continues | `resources.conversation`: the earlier visit's id to restore from, this visit's id to save under |
| the model | `resources.secrets`: the key for that model family |
| turns, cost, the result | `output.sinks`: `POST /station-runs/:id/sink` |
| the visit token | the header secret, created for the visit and deleted when its abort is claimed |
| always | `resources.skills_source`: the floor's `/skills`, where the pod fetches the agent's settings |
| always | `permission_mode: bypass`, unless the definition says otherwise |

**The model is checked before dispatch.** When an agent visit opens, the floor judges its model against the catalogs of the live clusters whose tags cover the visit's dispatch tags (`modelAvailability`, `packages/store/src/model-availability.ts`). A catalog answers yes when an entry of the model's vendor lists it, no when such an entry has no error and does not list it, and "unverified" otherwise: no catalog, no entry for the vendor, an entry with an error, or a model id whose vendor the floor cannot tell. When a vendor has an entry with `provider: foundry`, only those entries count, because that cluster runs the vendor's CLI on Foundry. Only when every such cluster answers no does the visit fail at once, with `agent <id> names model <model>, which no cluster can run (catalog refreshed <time>)`, and no Agent is created. An agent with a `model_fallback` is refused only when every such cluster answers no for the fallback too (`names model <model> and fallback <fallback>, which no cluster can run`): otherwise the visit is dispatched on its first model, the agent CLI fails on it, and the cluster runs the fallback. Any yes or "unverified" dispatches as before, so a cluster with the catalog switched off changes nothing.

The floor names a model, and the cluster agent owns the secret for it, in its own cluster. The cluster agent says which key that is where it is not the usual API key. A laptop running on a Claude subscription holds `CLAUDE_CODE_OAUTH_TOKEN`. The name must be a key that exists, because the pod's reference to it is not optional. The prompt is rendered once, by the subsystem, from `parameters`. The floor does not render it a second time.

**What the subsystem requires, learned by running it.**

- A header secret holds a header, `Authorization: Bearer <token>`, not a token. A value with no colon is dropped without a word.
- An MCP server's `headers_secret` is read another way: its whole value is sent as the value of the `Authorization` header. So a gateway token's key holds `Bearer <token>`.
- The agent is started with a settings file fetched from `skills_source`. With none the agent dies at once, so the floor serves one.
- The conversation is saved under an id the agent takes as its session id, which must be a uuid. So it is the visit's id, and `sessionRef` on the report stays what it was, the hash of the archive.
- A pod has nobody to answer a permission prompt, so without `bypass` every tool is refused.
- A station's run history is never 0. At 0 the controller deletes a finished `Agent`, reconciles the copy still in its cache, and runs the job again.
- The `skills_source` an agent definition's `config` names serves each named skill and the agent's `settings.json`, hooks included.
- An MCP server's `headers_secret` names a key that must exist in `agent-secrets`. If it is missing, the pod never starts. `headers` and `env` replace `headers_secret`, which keeps working.
- A url in `config` is a fact about one environment. A gateway at a cluster address is at `host.minikube.internal` on a laptop. A variant is keyed by repo, not by environment, so a definition naming a url works in one place.

> **Not built yet.** `command` and `workdir` in an agent definition's `config`.

**The sink takes one event per request**, each in the subsystem's envelope, `{source, event}`.

- A line of the agent's own stream becomes a `turn` record.
- Its result line becomes an `llm_call` record with the cost.
- An event over the 64 KiB of a record is stored whole as a blob, and its record is a stub that names the blob as `storedRef`. A result's stub keeps the cost and the first 8,192 characters of the text; the report is read from the whole ([validated by reports changes_requested and costs $1.5 when a result of 70,000 characters ends in that marker](../apps/api/src/routes/sink-oversized.test.ts#L20)).
- A file event for an uploaded file becomes a produced item, if the station declares it and the blob is really in the store.
- The lifecycle event that ends the visit becomes `station_run.reported`, once however often it is posted. That event is the agent phase ending either way, or the init phase failing. One exception: when the agent definition names a `modelFallback` and the agent phase fails with an exit code from 1 to 127 other than 124, the subsystem restarts the agent once on that model, so the sink keeps a `fallback` record, moves the visit's deadline to now plus `timeoutMinutes`, and reports at the second run's end instead. The record keeps the pod the first end came from: the fallback run has a pod of its own, so an end from the first pod is the first end posted again and changes nothing.

The outcome is parsed from the result's text. `LORE_NODE_RESULT:` is read first, then the last `REVIEW_RESULT:` verdict, then the outcome is `success`. A marker that is there and cannot be read is `failed`, and so is a marker or a verdict naming an outcome the station does not list. The marker starts its line of output, and one wrapped in backticks, as an agent copies it from a prompt, is read the same. A station with `result_required: true` takes no `success` from silence, so an agent that printed neither marker nor `REVIEW_RESULT:` verdict is `failed`, with the error `the agent ended without a LORE_NODE_RESULT or REVIEW_RESULT line, and its station requires one`. An agent that printed no `LORE_NODE_RESULT:` line is also `failed` when any one `file` its station produces, other than one with `from: output`, was not written, with the error `the agent ended without a LORE_NODE_RESULT line and without producing <name> (<path>)`. So silence is `success` only at a station that produces no such file. Only outcomes and produces the station declares are taken.

A pod killed from outside posts nothing. Its visit fails at its deadline.

## Distribution and presence

A new version of an agent definition does not wait for a visit to reach the clusters.

0. A cluster is created with `POST /clusters`, which returns its own token once. The cluster agent sends it as its Bearer token, and a chart install of a satellite cluster reads it from `clusterAgent.existingSecret`, needing no api Secret or Postgres values. A cluster created this way has no last-seen time until its agent first registers, so until then it is neither live nor counted by presence. `POST /clusters/{id}/token` gives a cluster a new token, its first for one on the service token. The token it replaces is kept in `previous_token_hash` and keeps authenticating until the new token is first used, unless the request says `revokePrevious`.
1. A cluster agent registers under its cluster id (`PUT /clusters/{id}`) on start and every minute after, with `{tags, build, subsystem, models}`. These are the tags it claims by, its own build sha, and the agent subsystem its cluster runs. `subsystem` is `{version, clis: {claude, codex, gemini, opencode}}`, read from the subsystem's `agent-subsystem-versions` ConfigMap, or null when it cannot be read. `models` is the `status` of the subsystem's `ModelCatalog default` (`{refreshedAt, vendors: [{vendor, provider, secretRefs, error, models: [{id, displayName}]}]}`), or null when it cannot be read. `build`, `subsystem` and `models` are optional, so an older agent registers with its tags alone. `GET /version` lists them per live cluster. `GET /clusters` lists every cluster, offline and never seen ones too, with its tags, when it was created and last seen, and whether it is live or paused.
2. A put that makes a new latest version writes one `agent_definition.changed` event per registered cluster, tagged `cluster:<id>`, in the put's own transaction. A cluster registering later gets one for every agent definition whose latest version it does not hold.
3. The cluster agent claims its own events like a dispatch, and applies the recipe of each variant. `GET /agent-definitions/{id}/recipes` returns the settings a visit of that variant is briefed with, so the pushed recipe is the one a visit names. The cluster agent reads the latest version when it handles the event, never the one the event named, so a late or repeated event cannot set a cluster back.
4. It acks only once kube reads that version back. Anything else fails the event, which the queue tries again with backoff.
5. It watches its recipes and reports what kube holds as `agent_definition.reported`. A recipe edited in kube by hand (prompt, model, image, timeout) is adopted by the floor as the newest version, `created_by: cluster:<id>`, and goes to the other clusters by step 2. A cluster reporting an older version the floor has stored is only behind, and nothing is adopted. A body that a put would refuse is recorded as what that cluster holds and adopted by nobody, and the cluster gets the latest version back when it next registers.

`GET /agent-definitions/presence` answers per agent definition. It says `all` when every cluster seen in the last five minutes holds the latest version, `some` when one holds a version but not every one the latest, and `none` when none holds any, or when no cluster was seen in the last five minutes. Each entry also carries `modelAvailable`: the base settings' model judged against the model catalogs of the live clusters that could take its visits (those whose tags cover `kind:agent` and the definition's tags, as at dispatch), `true`, `false`, or `"unverified"` when no catalog can tell or the definition names no model. `GET /agent-definitions/{id}/clusters` answers what each cluster read back out of its kube.

`worker_claims` keeps, per tag, who last claimed it and when: `tag`, `claimed_by`, `last_claim_at`. Every valid `POST /events/claim` writes it, one that claims nothing included, so it is the only trace of a claim that found no event. `GET /workers` reads it. The in-memory floor keeps it outside the snapshot and forgets it on restart.

## Templates

Routes, prompts and start-argument mappings reference only declared names, which are a station's needs or an event payload's fields. Templates are logic-less and single-pass. No value is escaped: it is put in as it is, and it never enters a shell or a query. A start template takes only a top-level field of the payload that is text, a number or a boolean, and its rendered value is at most 4096 bytes.

## Security: how the rules are enforced

> **Not built yet**, of the list below: the branded route type, fuzzing, the threat models, and the second reviewer. Built: the template engine as one module, with tests named after the attacks. The lint fence around it (below). The visit token, with tests proving it reaches only its own visit and only the eleven routes a visit is given, every other route being a service's alone. No outbound request from the floor.

- Rules are tests first, each with a hostile input named after the attack.
- There is one module per boundary: templates, routes, tokens. A lint rule fences the template engine inside its module. The rule is ESLint's own `no-restricted-imports`, in this repo's `eslint.config.mjs`. Any import or re-export of `template` is an error except in `template.ts`, its test, and `event-match.ts`, the one caller, which renders start arguments. The package index does not export `renderTemplate`.
- Template scope is a type holding only declared names. Secrets cannot be an `Item`. A route is a branded type.
- Templates, routes and report payloads are fuzzed.
- There is a threat model per kind, and a test proves the token refuses everything else.
- Prompt injection is contained. Items carry who produced them, external values are delimited, and a node that pushes or merges needs a review or human node on every path into it.
- The floor makes no outbound request, so it cannot be steered at an internal address.
- Dependency audit, secret scanning, short-lived scoped tokens.
- Boundary code needs a second, security-focused reviewer.

## The store

```ts
interface AssemblyRunStore {
  start(input: StartRun): Promise<{ run: Run; joined: boolean }>;
  get(runId): Promise<Run | null>;
  list(filter, page): Promise<Page<Run>>;
  cancel(runId, reason): Promise<Run>;
  fail(runId, reason): Promise<Run>;                    // a run that cannot go on
  bag(runId): Promise<Record<string, Item>>;
  next(runId): Promise<Transition>;                     // pure
  settle(runId): Promise<Run>;

  openVisit(runId, nodeId, iteration, requestedBy?): Promise<{ visit: Visit; created: boolean }>;
  openVisitByHand(runId, nodeId, requestedBy): Promise<{ visit: Visit; created: boolean }>;
  nodeStartedBy(runId, eventName): Promise<string | null>;
  report(visitId, report: Report): Promise<Visit>;      // exactly once
  visits(runId): Promise<Visit[]>;
  visit(visitId): Promise<Visit | null>;
}
```

| event | handler calls |
|---|---|
| an assembly line's start event | `start` |
| a node's start event, with an iteration | `openVisit` |
| a node's start event, without one | `openVisitByHand` |
| a node's start event the store refuses | `fail` on the run, and the event is dead |
| an event a human node's `reports` names | `report` on that node's open visit |
| `station_run.reported` | `report`, then `next`; the store wrote the follow-up |
| a dispatch past `queue_wait`, a visit past its deadline | `report` with `failed`, by the sweeper: `error: unclaimed` for the dispatch, `error: timeout` for the visit |
| any other event | `report` on the waiting nodes it answers for, then `start` for each line declaring it |

## Events: the queue and the loop

```sql
create table events (
  id              bigserial primary key,           -- the cursor
  name            text not null,
  payload         jsonb not null,
  dedupe_key      text unique,                     -- a repeated post is the same event
  tags            text[] not null default '{}',    -- dispatch and abort: a claimer must offer all of these
  run_id          uuid,
  not_before      timestamptz not null default now(),
  created_at      timestamptz not null default now(),
  claimed_at      timestamptz,
  claimed_by      text,
  renewed_at      timestamptz,              -- last renewal; staleness reads the later of this and claimed_at
  acked_at        timestamptz,
  attempts        int not null default 0,
  last_error      text,
  dead_at         timestamptz,
  dropped_at      timestamptz                      -- by cancel
);
create index events_claimable on events (not_before, id)
  where acked_at is null and dead_at is null and dropped_at is null;
create index events_by_run on events (run_id, id);
create index events_acked_claimed_at_idx on events (claimed_at)
  where acked_at is not null and claimed_at is not null;  -- /metrics: claim latency of the last hour
create index events_dead_idx on events (id) where dead_at is not null;  -- /metrics: dead events
```

| name | posted by | claimed by |
|---|---|---|
| `node.<id>.start` | the store | the floor |
| `station_run.dispatch`, `station_run.abort` | the store | workers, by tag |
| `station_run.reported` | a station, the sink | the floor |
| `internal.run.started`, `internal.run.settled`, `internal.run.reopened`, `internal.cost.missing` | the store, and no one else: one posted to `/events` is refused | the floor, for lines that start on them |
| `schedule.<name>.tick` | the schedule, and no one else: one posted to `/events` is refused | the floor |
| `github.*`, `manual.*`, anything else | outside | the floor |

The floor finds its own events by their dedupe keys, which begin with `schedule:`, `station_run.` or `internal.`. `POST /events` refuses such a key with 400, except `station_run.reported:<visit id>` on the report of that visit.

Events say which visit they came from or answered. `station_run.dispatch`, `station_run.abort`, `station_run.reported` and `internal.cost.missing` carry `payload.visitId`. Every event a visit's report enqueues (the next nodes' start events, a fan-out's branch starts, `internal.run.settled`) carries `payload.causedBy: { visitId }`. An outside event that answers a waiting node is written back with `payload.answeredVisitIds` (every visit it answered). A visit's own start event carries `nodeId` and `iteration`, which match it to the visit it opened.

The floor's loop runs on the instance holding the single-instance lease, a Postgres advisory lock on a dedicated session.

1. **Claim** a batch of events that are due, not acked, dead or dropped, and unclaimed, or claimed or last renewed more than 5 minutes ago, with `for update skip locked`.
2. **Dispatch** by name through a registry. Handlers call only the store.
3. **Ack** on success.
4. **Fail** by counting the attempt and backing off exponentially up to 10 minutes. After 8 attempts the event is dead, visible, and retryable by a person. An event that is acked, dead or dropped takes no further ack or fail, so a dead one keeps the error it died with.
5. A stale claim is reclaimable, which is what survives a crash.

A worker still at work keeps its claim with `POST /events/:id/renew`, which restarts the five minutes ([validated by gives worker B at 12:10 a dispatch worker A last renewed at 12:04, and worker C at 12:11 nothing](../packages/store/src/events-renew.test.ts#L60)). The station SDK renews each minute. Cluster agents and stations built with an older SDK do not renew, so their claims still go stale five minutes after the claim.

An event with no handler and no assembly line starting on it is acked and counted.

The lease is checked before every pass, because Postgres drops an advisory lock with its connection and tells nobody. A refusal from the store is never retried, and the event is dead at once. Anything else is retried.

**A schedule's tick enqueues its next occurrence before anything else is done with it.** A tick that is then refused is dead like any other refused event, and the schedule goes on. The refusal costs one tick. A tick that is retried enqueues the same occurrence again, which its dedupe key makes the same event.

**A dropped tick keeps its dedupe key.** Putting a schedule again drops its pending tick and enqueues a new one. With the cron unchanged the new one is due at the same occurrence, whose key the dropped tick still holds, so it takes that key with a number after it (`schedule:<name>:<time>:1`). Under the same key the enqueue would find the dropped tick, insert nothing, and leave the schedule with no pending event at all.

**Retention.** The events of a run are kept while it is open and for 30 days after it settles. The age counts from the run settling, never from the event. An old event of a run still open stays, and a run that settled yesterday keeps every event whatever its own age. Two groups are exempt and never deleted. One is the `internal.*` events, the audit log. The other is any event that belongs to no run (outside events, schedule ticks), whose dedupe key is what keeps a redelivery from firing twice. The floor's loop does it beside the blob reaping, on the instance holding the lease, every `FLOOR_REAP_MS` (default an hour).

## Costs

The floor collects every cost itself.

- **One source.** Every model call is an `llm_call` record, written as it happens, by the sink for agent pods and by the SDK for services.
- **Cost rows are never dropped.** A batch that is oversized or partly malformed still has its sound `llm_call` rows written, and is answered 400: `errors` names each refused record by its place and `detail` says how many rows were written. Send only the refused records again, since a row sent twice is counted twice. A record that arrives after the visit has reported is kept, so a late cost is still counted.
- **Missing cost is an anomaly.** An agent visit that ends with no `llm_call` record stating a `costUsd` raises `internal.cost.missing`, naming the visit, its node and, like the other internal events, the run and its line, so another line that starts on it runs in that run's repo ([validated by starts the audit line in re-cinq/lore, as nightly, on the unpriced visit of a nightly build run](../packages/store/src/outside-events-cost.test.ts#L55)). It never fails the visit, and a replayed report raises it once. It is the same reading as the missing-cost count in `GET /costs`, so the two never disagree.
- **Crashes still cost.** Records are written during the visit.
- **Rollups are queries.** Visit, run and aggregate cost are sums over records, in SQL. That is `CostsStore.summary`, grouped by day, line, station or model, over `GET /costs`.
- **An agent that says what it cost is believed.** Claude ends with a price. Gemini and Codex end with tokens and no price, and are priced from the agent definition's `prices`. Codex counts what it read from the cache inside its `input_tokens`, so the floor takes that part out and prices it as `cache_read_input_tokens`. The cache is priced as any other reading unless a cache price is stated.
- **Each model wants its own price.** An agent calls more than the model it was given, such as a cheaper one to classify or to compress what it has read. Each is priced at its own rate, so each wants its own entry in `prices`.
- **A cost that is short says so.** A model with no price is named as `unpriced` on the visit and in every sum of `GET /costs` it is part of, and its part is left out of the cost.
- **A visit is priced when it ends**, at the prices of the definition it opened with. A price that changes later changes no visit already opened.
- **A filtered summary reads only what it filters to.** The filter (run, repository, line, station, dates) picks the visits first, and only those visits' records are summed, so the cost of one run does not read every record the floor holds ([`sums only run r1's model calls when two runs hold calls`](../packages/store/src/costs.test.ts)).

## Concurrency

- `(run, node, iteration, branch)` is unique (an ordinary visit has no branch), so a redelivered start event does not dispatch twice.
- Taking a report to the next step holds a lock on the run for that transaction, so of several branches reporting together the last to commit sees them all and launches the join once.
- A report is a compare-and-set on `report is null`.
- `(repo, subject_key)` is unique among open runs, and no repo counts as a repo of its own. Two starts with the same subject and no repo join.
- Nothing holds a lock across a network call.
- A run's journal is numbered under a lock on the run, held until the writing transaction ends. Two visits of one run writing at once are numbered one after the other, and a number is never skipped.

## The run journal

A record's `seq` counts within one visit and one kind. A run had no single order, so nobody could ask "what happened in this run since I last looked". The journal is that order. It is the table `run_feed`, one row for everything that happens in a run, numbered 1, 2, 3 per run with no gap.

| entry | written when |
|---|---|
| `record` | a `log`, `turn`, `llm_call`, `produced` or `fallback` record is appended to a visit of the run |
| `visit_opened` | a visit is opened |
| `visit_claimed` | a worker claims the visit's `station_run.dispatch` |
| `visit_gave_up` | that dispatch is dead-lettered: nobody will work the visit |
| `visit_reported` | a visit's report is written |
| `run_settled` | the run gets its `finished_at` |
| `run_reopened` | a start by hand clears it again |

- **Postgres writes it, by trigger.** Records, visits and runs are written in at least seven places. A trigger cannot be forgotten by the eighth.
- **An entry points, it does not copy.** It holds the visit's id and the record's key. The body is joined in when the journal is read, so nothing is stored twice. A `run_settled` entry is the exception: it keeps its settling's outcome, reason and finishing time, since a run can settle more than once.
- **A `session` record is left out.** It is the sink's own note of where a conversation was saved.
- **Every entry is announced.** The trigger calls `pg_notify` on channel `floor_run_feed` with the schema, the run's id and the entry's kind, and no body, because a notice holds 8000 bytes. Whoever hears it reads the journal from its own cursor. The notice is sent when the transaction commits, so what it announces can be read.
- **A run starting is announced and not journalled.** A trigger on `assembly_runs` sends the same notice with the kind `run_started` and writes no entry. The journal is a run's, and a start is the floor's news. A listener of the whole floor hears every kind but `record`.
- **A notice is the database's, the journal is the schema's.** Floors that share a database, a schema each, hear each other's notices and drop them by the schema they name.
- **A run that settled before the journal has none.** One that was open then has the entries made since. Both stay readable by `/station-runs` and `/station-runs/:id/records`.

`RunJournal.since(runId, after, limit)` reads it. `PgRunNotifier` listens, on one connection of its own per process, opened when the first viewer comes. When that connection is lost it listens again, waiting longer each time, and tells every viewer to read again from its cursor, since notices sent in between were missed.

## Tables

Postgres. Thirteen tables. Seven are below. `clusters` and `cluster_agent_definitions` are in migration `0007_clusters.sql`, see "Distribution and presence", and the other four are in the migrations that came after it.

```sql
-- every definition. Content-hashed without its declared prose; a put that rewords only that prose updates the row.
create table definitions (
  kind        text not null,                       -- line | repo_line | station | agent_definition | schedule | migration
  id          text not null,
  hash        text not null,                       -- sha256 of body
  body        jsonb not null,
  archived_at timestamptz,
  created_by  text,
  created_at  timestamptz not null default now(),
  primary key (kind, id, hash)
);
create index definitions_latest on definitions (kind, id, created_at desc);

-- A repository's own version of a line is a `repo_line` definition whose id is the line id, an `@` and the repository's
-- canonical name (`code-review@github.com/acme/widgets`; `repoLineId` in the store builds it, and a repository's name holds no `@`).
-- Its versions, archiving and hashes work as any definition's. No other table knows of it: a run keeps `line_hash`, and is on its
-- repository's version when that hash is a version of `repo_line` `<line_id>@<repo>`. The API names that on the run as `lineScope`.

create table assembly_runs (
  id           uuid primary key,
  line_id      text not null,
  line_hash    text not null,
  repo         text,                                -- null: the run belongs to no repository
  subject_key  text,
  start_items  jsonb not null,
  started_by_schedule text,                         -- the schedule whose tick started the run, or started the run that started it; null: a service started it
  outcome      text,
  reason       text,
  created_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create unique index assembly_runs_subject_open on assembly_runs (repo, subject_key) nulls not distinct
  where subject_key is not null and finished_at is null;
create index assembly_runs_list on assembly_runs (created_at desc, id desc);

create table station_runs (
  id                    bigserial primary key,      -- the replay's order
  station_run_id        uuid not null unique default gen_random_uuid(),
  assembly_run_id       uuid not null references assembly_runs(id),
  node_id               text not null,
  iteration             int  not null,
  station_hash          text,
  agent_definition_hash text,
  input                 jsonb not null,             -- the Brief
  report                jsonb,                      -- the Report
  worker                text,
  requested_by          text,
  deadline              timestamptz,
  opened_at             timestamptz not null default now(),
  finished_at           timestamptz,
  outcome               text generated always as (report->>'outcome') stored,
  session_ref           text generated always as (report->>'sessionRef') stored,
  unique (assembly_run_id, node_id, iteration)
);
create index station_runs_open on station_runs (deadline) where report is null;
create index station_runs_by_run on station_runs (assembly_run_id, id);

create table events ( ... );                        -- above

create table blobs (
  hash text primary key, bytes bytea not null, size bigint not null,
  content_type text, created_at timestamptz not null default now()
);

create table visit_uploads (                          -- what each visit stored with its own token
  station_run_id uuid not null references station_runs(station_run_id),
  hash           text not null,
  uploaded_at    timestamptz not null default now(),
  primary key (station_run_id, hash)
);

create table station_run_records (
  station_run_id uuid not null,
  kind           text not null,                     -- log | turn | llm_call | produced | session | fallback
  seq            int  not null,
  body           jsonb not null,
  at             timestamptz not null,
  primary key (station_run_id, kind, seq)
);
```

```sql
-- the run journal: everything that happens in a run, in one order. Written by triggers.
create table run_feed (
  run_id      uuid   not null references assembly_runs(id) on delete cascade,
  seq         bigint not null,                      -- the cursor: 1, 2, 3 with no gap, per run
  kind        text   not null,                      -- record | visit_opened | visit_claimed | visit_gave_up | visit_reported | run_settled | run_reopened
  visit_id    uuid,
  record_kind text,
  record_seq  int,
  settling    jsonb,                                -- of a run_settled entry: the outcome, reason and finishedAt of that settling
  at          timestamptz not null default now(),
  primary key (run_id, seq)
);
```

A Postgres `bytea` blob store is the default (decided 2026-09-25). Lore uses an object bucket behind the same port. A blob is reaped when it is more than a day old and nothing names its hash, whether or not a run is open. What names a blob is a run's start items, a visit's report, its saved conversation and its `produced` records, the `files` of an assembly line, and the upload of a visit that is still open.

The loop reaps once an hour, and only blobs more than a day old. The age counts from the floor's clock when the blob was stored ([validated by is the floor's clock time 2026-01-01 for hello stored with $method](../packages/store/src/blobs.test.ts#L51)). `POST /blobs` with a visit's token records the upload against the visit (`visit_uploads`), so a person's page may hold a file for a week before it reports. The upload stops naming the blob when the visit reports ([validated by reaps note.md once the visit that uploaded it reported without naming it](../packages/store/src/blobs-reap.test.ts#L117)) or its run finishes ([validated by reaps note.md once its run was cancelled with the uploading visit left open](../packages/store/src/blobs-reap.test.ts#L125)). An upload made with the service token belongs to no visit, and has a day to be named. A file an assembly line seeds into its runs is named by the assembly line, and kept.

## Mapping from lore's columns

| lore | here |
|---|---|
| `assembly_runs.blueprint_name`, `blueprint_hash` | `line_id`, `line_hash` |
| `assembly_runs.graph` | not stored, the assembly line version is immutable |
| `assembly_runs.args` | `start_items`, plus each report's `produced` |
| `assembly_runs.status` | derived from `finished_at` and `outcome` |
| `assembly_runs.task_id`, `branch` | run arguments: a `value` item and the `git` item's branch |
| `assembly_runs.resumed_from_*`, `inherited_node_count` | none, a waiting run is an open visit |
| `station_runs.input` | `input`, now the channel and not only a record |
| `station_runs.outcome` | `outcome`, generated from the report |
| `station_runs.failure_class`, `failure_detail` | `report.error` |
| `station_runs.agent_cr_name`, `cluster_agent_id` | `worker` |
| `station_runs.status`, `claimed_at`, `launch_attempts`, `dispatch_spec`, `required_tags` | the `station_run.dispatch` event |
| `station_runs.commit_sha` | none, lore never writes it |
| `agent_run_events`, `agent_run_turns`, `llm_calls`, `pod_log_chunks` | `station_run_records` by kind |
| `audit_log` | `internal.*` events |
| `events.dedupe_key` | `dedupe_key` |
