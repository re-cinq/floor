# Agent pods

A visit of an agent station is worked by a pod of the ai-agent-subsystem, which the cluster agent creates from the visit's brief and which reports to the floor by itself. This spec says what the brief holds, what a pod posts to the sink of its visit and what the floor records of it, how a model fallback delays the end of a visit, how a conversation is continued, and what the visit routes answer. The design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, in the section "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod", and [api_sketch](../../docs/api_sketch.md) lists the routes. How a dispatch is claimed, the check of the model before dispatch and how the outcome is read from the agent's result are in [dispatch](../dispatch/spec.md), the deadline of a visit and what a cluster agent does with an Agent that ended without a report are in [sweep](../sweep/spec.md), what a visit token reaches is in [security](../security/spec.md), and what a cost record counts for is in [costs](../costs/spec.md).

## The brief

- `GET /station-runs/{id}/brief` answers the run, the assembly line and the node of the visit, each need with its kind, its path and its access, and the resolved settings of the agent.
- On a floor with no git credential provider, the brief of a visit that would write to a repository is refused, so no pod is launched for a visit that could not push.
- A worker asks for the brief again after it launches a visit, and when that brief is refused it deletes what it just made.

## The pod

- No code of Floor runs in an agent's pod: the pod runs the ai-agent-subsystem, the cluster agent opens no watch on it, and what the pod does reaches the floor through the sink of its visit.
- `GET /skills/settings.json` serves the agent's settings to a caller who presents no credential, because the pod's init presents none.

## The sink

- `POST /station-runs/{id}/sink` takes one event per request, in the subsystem's envelope of a source and an event.
- A line of the agent's own stream that is posted to the sink becomes a `turn` record on the visit.
- The agent's result line that is posted to the sink becomes an `llm_call` record with the cost on the visit.
- A file event for an uploaded file becomes a produced item only when the station declares the item and the blob is in the store.
- The lifecycle event that ends the visit, which is the agent phase ending either way or the init phase failing, becomes the report on the visit.
- A pod that printed no `LORE_NODE_RESULT` line and wrote none of the files its station declares by path fails its visit, whatever exit code its supervisor reported.

## The model fallback

- When the agent definition names a model fallback and the agent phase fails with an exit code from 1 to 127 other than 124, the sink does not end the visit: it keeps a `fallback` record and reports at the end of the second run.
- The sink waits for a fallback run once: with the `fallback` record in place the next end is final, so a second failure is reported as `failed` and a third run is never waited for.
- An init failure, a timeout, a kill and a failure of an agent whose definition names no fallback end the visit at once, with no `fallback` record.

## Conversations

- An agent station with `conversation: continue` and no `conversation_key` resumes the conversation of the last successful visit of the same node in the same run.
- An agent station with `conversation: continue` and a `conversation_key` resumes the conversation of the last successful visit of the same node, in a run on the same repository whose bag holds the same value under that name.
- With no conversation to resume, the agent starts a new conversation.
- The brief of a visit that continues a conversation names the earlier visit and not its archive, and the floor finds the archive by the visit that saved it.
- `POST /conversations/{visitId}` saves the archive of a visit's conversation as a blob and notes it on the visit, and a station that continues saves its first round too.
- `GET /conversations/{visitId}` answers the archive that visit saved, to a service or to the visit that continues it.

## What the visit routes answer

- `GET /station-runs` requires a run, and a node, a station, whether the visit is open, and a floor on when it opened narrow the list.
- Each visit that `GET /station-runs` lists carries its cost, which is what the latest `llm_call` record of the visit states, or null when nothing was counted for the visit.
- `GET /station-runs/{id}/records` requires a filter by kind, which is `log`, `turn`, `llm_call` or `fallback`, and takes an optional cursor to follow a visit live.
