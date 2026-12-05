# @floor/agent-runner

The claim loop that runs agent stations, with nothing of where they run. It claims `station_run.dispatch`, `station_run.abort` and `agent_definition.changed` events from a floor over HTTP, and hands each one to an `AgentLauncher`. `apps/cluster-agent` runs it with the Kubernetes launcher. Studio will run it with a local one. Private to this repository: Studio bundles what it uses into its own `dist`.

## Running an agent CLI on the host

`vendor.ts` names the CLI a model runs on, `agent-command.ts` builds its argv (`claude` or `codex`), `render-prompt.ts` fills a prompt's `{name}` parameters, and `run-process.ts` spawns the CLI in a folder, streams its lines and cancels its process group. Studio's Run tab uses them today, and the local launcher will.

## The launcher

`claim-loop.ts` calls an `AgentLauncher` (`agent-launcher.ts`):

- `launch(visitId, brief)` on a dispatch;
- `abort(visitId)` on an abort;
- `ended()` for the agents that finished, each given by its visit id with a `token()` that is read only when the visit is due a failed report.

A launcher that rejects fails the event with its message.

The optional `recipes` is a `RecipeHolder` (`recipe-holder.ts`):

- `hold(recipes)` resolves to the body the cluster holds. The loop posts that body as `agent_definition.reported`, and posts nothing for none.
- `sweep(now)` removes unused recipes.

A loop without a holder never sweeps, and fails a definition change with "this cluster holds no recipes".

## The idle backoff and the liveness log

`poll-loop.ts` ticks, then sleeps 5 seconds after an idle tick, growing to a minute while nothing comes. A `[cluster-agent] alive, ...` line says what the last tick did, at most once a minute (`liveness.ts`). `stoppable.ts` stops the loop and cuts an idle sleep short. A dispatch in flight is finished first.

## An Agent that ended without its visit reporting

`ended-agents.ts` decides which ended agents are due a failed report:

- the agent finished more than a grace ago;
- it is failed once per visit per process;
- it is forgotten when the launcher no longer lists it.

The loop then posts the failure with the visit's own token. Why it is always a failure, and why there is no report without a token, is in [the cluster agent's README](../../apps/cluster-agent/README.md) under the same heading.

## Tests

- `claim-loop-launcher.test.ts`: the loop through a fake launcher and holder.
- `claim-loop-failures.test.ts`: a register, a claim, or a launch and its event's fail that reject.
- `ended-agents.test.ts`, `liveness.test.ts`, `poll-loop.test.ts`, `stoppable.test.ts`: the pure rules.
- `vendor.test.ts`, `agent-command.test.ts`, `render-prompt.test.ts`, `run-process.test.ts`: running a CLI on the host.
- `testing.ts`: the fakes, exported as `@floor/agent-runner/testing`. Cluster-agent's Kubernetes tests use them.
