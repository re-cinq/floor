# Agent pods

A visit of an agent station is worked by a pod of the ai-agent-subsystem, which the cluster agent creates from the visit's brief and which reports to the floor by itself. This spec says what the brief holds and when it is refused, what the cluster agent gives the pod, what a pod posts to the sink of its visit and what the floor records of it, how a model fallback delays the end of a visit, how a conversation is continued, and what the visit routes answer. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod", and [api_sketch](../../docs/api_sketch.md) lists the routes. How a dispatch is claimed, the check of the model before dispatch and how the outcome is read from the agent's result are in [dispatch](../dispatch/spec.md), the deadline of a visit and what a cluster agent does with an Agent that ended without a report are in [sweep](../sweep/spec.md), what a visit token reaches is in [security](../security/spec.md), what a cost record counts for is in [costs](../costs/spec.md), how records are posted and read is in [records](../records/spec.md), and what else the list of visits answers is in [run-reads](../run-reads/spec.md).

## The brief

- `GET /station-runs/{id}/brief` answers the run, the assembly line and the node of the visit, each need with its kind, its path and its access, and the resolved settings of the agent.
- On a floor with no git credential provider, the brief of a visit that would write to a repository is refused, so no pod is launched for a visit that could not push.
- A worker asks for the brief again after it launches a visit, and when that brief is refused it deletes what it just made.
- The brief carries the visit token, the iteration, the floor's address, what the station produces and `deadlineMinutes`, which is the whole minutes left until the deadline of the visit and at least 1.
- `GET /station-runs/{id}/brief` answers 404 for an id that names no visit.
- The brief gives a `file` need the URL of its blob on the floor, and a `git` need the URL of its repository and the commit the item carries, or the branch when the item carries no commit, or `HEAD` when it names no branch, with `read` access unless the need declares another.
- An optional `file` or `git` need that the bag does not hold is left out of the brief.
- A visit whose brief the floor refuses for a reason of its own configuration fails with the floor's reason at the next pass of the sweeper, and its dispatch is not acked as if the visit were done. ([validated by returns 422 with the reason](../../apps/api/src/routes/brief-refused.test.ts#L44))

## The pod

- No code of Floor runs in an agent's pod: the pod runs the ai-agent-subsystem, the cluster agent opens no watch on it, and what the pod does reaches the floor through the sink of its visit.
- `GET /skills/settings.json` serves the agent's settings to a caller who presents no credential, because the pod's init presents none.
- The Agent of a visit is named `floor-<visit id>`, and it carries the visit's needs, file downloads, repositories to clone, the sink, the uploads of the files the station produces by path, and the conversation to continue or save.
- A visit that may write to a repository is given the git identity `Floor Agent <floor-agent@re-cinq.com>` as author and committer unless its definition sets those variables itself, and a visit that only reads is given none.
- A pod whose model or fallback model is a Gemini model is told `GEMINI_CLI_TRUST_WORKSPACE=true`.
- The pod's model key is the key of `agent-secrets` that the definition's `config.model_secret_key` names, or else the key of the model's family by the start of the model's name, which is `ANTHROPIC_API_KEY` for `claude`, `GEMINI_API_KEY` for `gemini` and `OPENAI_API_KEY` for `gpt` unless the cluster sets another, and a model of no listed family is given no key.
- The pod downloads its skills from the definition's `skills_source`, or from `<floor>/skills` when the definition names none.

## The sink

- `POST /station-runs/{id}/sink` takes one event per request, with or without the subsystem's envelope of a source and an event.
- A line of the agent's own stream that is posted to the sink becomes a `turn` record on the visit.
- The agent's result line that is posted to the sink becomes an `llm_call` record with the cost on the visit.
- A file event for an uploaded file becomes a produced item only when the station declares the item and the blob is in the store.
- The lifecycle event that ends the visit, which is the agent phase succeeding or any phase failing, becomes the report on the visit.
- A pod that printed no `LORE_NODE_RESULT` line and did not upload every file its station declares, other than a file that is filled from the agent's output, fails its visit, whatever exit code its supervisor reported and whether or not it printed a `REVIEW_RESULT` line.
- A lifecycle event that does not end the visit, every file event, and any other event that is no object with a `type` become `log` records on the visit.
- `POST /station-runs/{id}/sink` answers 204 for an event it took, 404 for an id that is no uuid, and 409 for a uuid that names no visit.
- An event whose record would be over 64 KiB, or that carries a `storedRef` of its own, is taken like any other: the whole of it is kept in the blob store, and its record is a stub that names the blob as `storedRef`. ([validated by keeps $cut in the llm_call record and the whole body in the blob it names](../../apps/api/src/routes/sink-oversized.test.ts#L45), [validated by reports failed, as the posted Codex message says, when the line names a blob of its own as storedRef that says changes_requested](../../apps/api/src/routes/sink-oversized.test.ts#L76))
- The stub of a result line keeps its cost and the first 8,192 characters of its text, and the stub of any other event keeps its `type`, `subtype` and `apiKeySource`, and whether it holds words of the agent. ([validated by keeps the outcome and the cost of a result over the cap that counts $what](../../apps/api/src/routes/sink-oversized.test.ts#L144), [validated by keeps type, subtype and apiKeySource of a Claude init line over the cap in its turn record, and the whole line in the blob it names](../../apps/api/src/routes/sink-oversized.test.ts#L95))
- The report of a visit is read from the whole of its result line and of the turns that hold words of the agent, and never from their stubs. ([validated by reports changes_requested when a Codex message of 70,000 characters ends in that marker and turn.completed carries no text](../../apps/api/src/routes/sink-oversized.test.ts#L89), [validated by reports the changes_requested a Codex message says when the blob of a command_execution turn over the cap is gone](../../apps/api/src/routes/sink-oversized.test.ts#L125))
- `POST /station-runs/{id}/sink` answers 413 for an event over 8 MiB. ([validated by answers 413 to a post of 8 MiB and one byte, and leaves no record of it](../../apps/api/src/routes/sink-oversized.test.ts#L162))
- The result line of a visit is never dropped for being too long for a record, so the cost and the outcome of a visit do not depend on how much the agent said. ([validated by reports changes_requested and costs $1.5 when a result of 70,000 characters ends in that marker](../../apps/api/src/routes/sink-oversized.test.ts#L20))
- A visit is reported `failed` when its supervisor says a phase failed or when the agent's last result line says it erred, and the error is the agent's own last words, or the supervisor's reason when the agent said none, cut to 300 characters.
- An end with exit code 124 is reported with the error `timeout: the agent ran past its deadline`.
- For an agent whose result line carries no words, what it said is put together from its turns, which is the assistant messages of Gemini joined or the last message Codex completed.
- Codex's `turn.completed` and `turn.failed` lines are read as result lines, and Codex's input count is taken less what it read from its cache.
- Of the file events of one visit that name an uploaded file whose blob is in the store, only the first 200 count for what the visit produced. ([validated by produces $holds when the file event of review_findings is the $position](../../apps/api/src/routes/sink-file-events.test.ts#L36), [validated by forged upload: a file event naming a blob nobody stored produces nothing](../../apps/api/src/routes/sink.test.ts#L321), [validated by produces review_findings when 199 counted files and $ignored come before it](../../apps/api/src/routes/sink-file-events.test.ts#L46))
- The report of a visit carries as `sessionRef` the archive its conversation was last saved as before the end arrived.
- The end of a visit is one report however often it is posted: the first end the sink takes decides, and a later end that says otherwise is dropped while the first waits in the queue.

## The model fallback

- When the agent definition names a model fallback and the agent phase fails with an exit code from 1 to 127 other than 124, the sink does not end the visit: it keeps a `fallback` record and reports at the end of the second run.
- The sink waits for a fallback run once: with the `fallback` record in place the next end is final, so a second failure is reported as `failed` and a third run is never waited for.
- An init failure, a timeout, a kill and a failure of an agent whose definition names no fallback end the visit at once, with no `fallback` record.
- The `fallback` record names the pod of the first end when the post named one, so a first end that is posted again while the fallback run is working changes nothing, and only the end of the second run ends the visit. ([validated by answers 204 with no report, the 00:25 deadline and 1 fallback record when the same pod posts exit 1 again at 00:10](../../apps/api/src/routes/sink-fallback-repeated-end.test.ts#L70), [validated by keeps the pod in the fallback record of an end that named one, and no pod key for an end that named none](../../apps/api/src/routes/sink-fallback-repeated-end.test.ts#L119), [validated by reports success when the fallback pod succeeds after the first pod posted exit 1 twice](../../apps/api/src/routes/sink-fallback-repeated-end.test.ts#L79))

## Conversations

- An agent station with `conversation: continue` and no `conversation_key` resumes the conversation of the latest visit of the same node in the same run that did not fail and kept a conversation. ([validated by resumes sha256-first when visit 2 succeeded without a session](../../packages/store/src/assembly-run-store-conversation.test.ts#L78), [validated by starts a new conversation when the only earlier visit failed, though it kept sha256-failed](../../packages/store/src/assembly-run-store-conversation.test.ts#L57), [validated by resumes sha256-second, the newer of two kept conversations](../../packages/store/src/assembly-run-store-conversation.test.ts#L88), [validated by resumes nothing on node recap when only node post kept a conversation](../../packages/store/src/assembly-run-store-conversation.test.ts#L98), [validated by resumes nothing in the second run when only the first run kept a conversation at post](../../packages/store/src/assembly-run-store-conversation.test.ts#L107))
- An agent station with `conversation: continue` and a `conversation_key` resumes the conversation of the latest visit of the same node that did not fail and kept a conversation, in a run on the same repository whose bag holds the same value under that name.
- With no conversation to resume, the agent starts a new conversation.
- The brief of a visit that continues a conversation names the earlier visit and not its archive, and the floor finds the archive by the visit that saved it.
- `POST /conversations/{id}` saves the archive of a visit's conversation as a blob and notes it on the visit, and a station that continues saves its first round too.
- `GET /conversations/{id}` answers the archive that visit saved, once that visit has reported, to a service or to the visit that continues it.
- A visit that has a conversation to resume resumes it: a visit that the store closed as `cancelled`, which kept no conversation, does not hide the conversation an earlier visit of the node kept.
- `POST /conversations/{id}` answers 201 with the hash and the size of the archive, takes at most 256 MiB, and answers 404 for a visit that has reported or does not exist.
- `GET /conversations/{id}` answers the archive as `application/gzip`, answers 404 for a visit that saved none, and answers a visit that does not continue that conversation 403.
- The brief of the first visit of a station that continues a conversation says that the conversation is new and is to be saved.

## What the visit routes answer

- Each visit that `GET /station-runs` lists carries its cost, which is the sum of what all `llm_call` records of the visit state, or null when nothing was counted for the visit. ([validated by lists costUsd 0.3 and durationMs 10000 for a visit with calls of 0.1 and 0.2](../../apps/api/src/routes/station-runs.test.ts#L180))
