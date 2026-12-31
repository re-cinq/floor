# @floor/agent-runner

The claim loop that runs agent stations, with nothing of where they run. It claims `station_run.dispatch`, `station_run.abort` and `agent_definition.changed` events from a floor over HTTP, and hands each one to an `AgentLauncher`. `apps/cluster-agent` runs it with the Kubernetes launcher. Studio will run it with `LocalCliLauncher`, beside its embedded floor (`startEmbeddedAgents` in `packages/studio`, not used by the studio yet). Private to this repository: Studio bundles what it uses into its own `dist`.

## Running an agent CLI on the host

`vendor.ts` names the CLI a model runs on, `agent-command.ts` builds its argv (`claude`, `codex` or `gemini`, never holding the prompt, which the CLI reads on stdin), `render-prompt.ts` fills a prompt's `{name}` parameters, and `run-process.ts` spawns the CLI in a folder, streams its lines and cancels its process group. Studio's Run tab and the local launcher use them.

## The launcher

`claim-loop.ts` calls an `AgentLauncher` (`agent-launcher.ts`):

- `launch(visitId, brief)` on a dispatch;
- `abort(visitId)` on an abort;
- `ended()` for the agents that finished, each given by its visit id with a `token()` that is read only when the visit is due a failed report.

A launcher that rejects fails the event with its message.

A refused brief means "let go of this visit", whenever the loop hears it: the loop calls `abort` for the visit, acks the dispatch and counts it as settled. It asks twice: before `launch`, and once more after it, because the run may stop while the visit is being launched, and the stop's own `station_run.abort` may already have been handled by another loop serving the same tags, before there was anything to delete. A second ask that fails, or an abort that rejects, fails the dispatch. Its retry is refused on the first ask and lets go of whatever the first delivery left. Both launchers take an abort of a visit they never started as nothing to do.

The optional `recipes` is a `RecipeHolder` (`recipe-holder.ts`):

- `hold(recipes)` resolves to the body the cluster holds. The loop posts that body as `agent_definition.reported`, and posts nothing for none.
- `sweep(now)` removes unused recipes.

A loop without a holder never sweeps, and fails a definition change with "this cluster holds no recipes".

## The local launcher

`local-cli-launcher.ts` is an `AgentLauncher` that runs the station's CLI on this machine instead of in a pod. It reports as the pod's supervisor does, so the floor's sink stays the only way a report arrives:

- `launch` renders the prompt (the run's `{run_id}`, `{line_id}` and `{node_id}`, then the visit's needs, which win), picks `claude`, `codex` or `gemini` by the model, and starts it in `<root>/<visitId>`, after posting the rendered prompt as a `{kind:"prompt"}` log line, cut to the floor's 64 KiB record cap and marked `cut: true`. It refuses a visit with no agent settings, or a model with no CLI, before anything runs. A Gemini model runs `gemini --prompt "" --output-format stream-json --skip-trust`, as the cluster's pod runs it: the prompt comes on stdin, which gemini appends to the empty `--prompt`, and `--skip-trust` because headless gemini refuses an untrusted folder. `acceptEdits` is `--approval-mode auto_edit`, bypass is `--yolo`, and each writable folder is an `--include-directories`. The CLI signs in as you: with Vertex AI it needs `GOOGLE_CLOUD_PROJECT` and `GOOGLE_CLOUD_LOCATION` in the environment Studio starts in.
- A `{<name>_path}` in the prompt points into that folder, not the pod's `/workspace`. Each file need is downloaded there before the CLI starts. A need that cannot be fetched or written fails the visit as the pod's init does (`phase: "init"`, `could not fetch file need <name>` or `could not write file need <name>`), and the CLI never runs. So does a need whose path leaves the visit folder (`file need <name> is outside the visit folder`).
- Each git need is linked there before the CLI starts: a symlink at the need's path to the local checkout that the `checkoutOf(repoUrl)` option names. The launcher never clones and ignores the need's `ref`, so the agent works in the checkout as it is, with the host's own `git` and `gh`. A repository with no checkout, a checkout that is not a folder, a path that leaves the visit folder, or a link that cannot be made fails the visit as the pod's init does, and the CLI never runs.
- The optional `picksOfRun(runId)` option answers a run's own `root`, `permission`, `gitAndGh` and `checkoutOf`. A run's picks may also name `answeredHere: { nodeId, iteration }`, the one visit its owner answers itself: `launch` starts no agent for it and posts nothing. Picks given for the brief's run replace all four options for that visit, and a run without picks uses the launcher's own. A lookup that throws rejects `launch` before any folder is made. `runLocalAgents` takes `picksOfRun` too and hands it on.
- Both CLIs let the agent write only inside its working folder, and a linked checkout is outside it, so the launcher names each linked checkout to the CLI as one more writable folder (`--add-dir`).
- With the `gitAndGh` option and `acceptEdits`, claude gets `git` and `gh` as allowed tools, and codex gets network access in its sandbox. Codex under `acceptEdits` always runs with `--sandbox workspace-write`, since it reads only in a folder nobody trusted. Under `bypass` nothing is added: it already allows both. Codex always runs with `--skip-git-repo-check`, because it refuses a folder that is not a git repository and a visit's folder is not one.
- Each JSON line the CLI prints goes to the visit's sink with the visit's own token, in order. Other lines are skipped.
- When the CLI ends, every produced file it wrote is uploaded and posted as the supervisor's file event (`produced.<name>`), whatever the exit code. A produce taken `from: "output"` is left to the sink, and one whose path leaves the visit folder is never read. Each file goes on its own: a refused upload or file event skips only that file. Then the supervisor's lifecycle event follows: succeeded on exit 0, failed with the exit code, or failed with the reason the CLI could not start.
- If the floor refuses that last event, `ended()` lists the visit so the claim loop fails it. The visit's abort forgets it.
- `abort` stops the CLI and posts nothing more for that visit. An abort that comes while the launch is still preparing starts no CLI.
- A dispatch delivered again for a visit whose launch is preparing or whose CLI runs starts nothing, places nothing and posts nothing. It waits for the preparation, so it is acked with the first and fails with it. Once the end event is posted, a new delivery starts a CLI as the first did, replacing the links its git needs left.
- `stop` does that for every CLI still running and resolves once each has exited. Nothing is left in `ended()`. It is the local launcher's own, not part of `AgentLauncher`.

`launchers-by-vendor.ts` is an `AgentLauncher` that registers one launcher per vendor (`byVendor`) and a `fallback` for every other model. A visit is launched, and later aborted, on its model's launcher. Each launcher carries its own `name`, such as "on this machine" or "in a Kubernetes pod", which `nameFor(model)` gives.

`runLocalAgents` runs the claim loop with this launcher: it registers as the cluster in its settings (`local` by default), claims `kind:agent` and `cluster:<id>`, holds no recipes, fails a visit that ended with no report using that visit's token, and logs as `[local-agents]`. When the loop ends, or fails, it calls the launcher's `stop`, so its promise resolves only when no agent CLI is left running. `localAgentsSettingsFrom` reads its settings from the environment and refuses a missing floor address or token, an unknown permission, a `FLOOR_LOCAL_AGENTS_GIT_AND_GH` other than `1` or `0`, and a malformed checkout pair. `dist/local-agents-main.js` is the process built from the two, which `FLOOR_AGENTS=local npm start` runs (`docs/dev_loop.md`).

## The idle backoff and the liveness log

`poll-loop.ts` ticks, then sleeps after an idle tick: 5 seconds (`idleMs`), every time. Given a ceiling (`maxIdleMs`), the sleep doubles up to it while nothing comes, and starts over after a tick that found something. `loopTimingsFrom` reads both, and the two `FLOOR_ENDED_AGENT_*` waits, from the environment: unset or empty means the default, and anything but a whole number of milliseconds from 1 to 2147483647 is refused before the loop starts, naming the variable. A `[cluster-agent] alive, ...` line says what the last tick did, at most once a minute (`liveness.ts`). `stoppable.ts` stops the loop and cuts an idle sleep short, one begun after the stop included, since a tick in flight when the stop comes still sleeps once it returns. A dispatch in flight is finished first.

## An Agent that ended without its visit reporting

`ended-agents.ts` decides which ended agents are due a failed report:

- the agent finished more than a grace ago;
- it is failed once per visit per process;
- it is forgotten when the launcher no longer lists it.

The failure names the Agent's `failureReason` and exit code when the subsystem gives them, as in `the agent ended (Failed: DeadlineExceeded: Job was active longer than specified deadline, exit code 137) and its report never arrived` ([validated by fails Failed agents with reason DeadlineExceeded and exit code 137, with BackoffLimitExceeded only, with exit code 137 only, and with neither, each with what it has](src/claim-loop-launcher.test.ts#L89)); an exit code of 0 is left out. The loop then posts the failure with the visit's own token. Why it is always a failure, and why there is no report without a token, is in [the cluster agent's README](../../apps/cluster-agent/README.md) under the same heading.

## Tests

- `claim-loop-launcher.test.ts`: the loop through a fake launcher and holder.
- `local-cli-launcher.test.ts`: the local launcher against a fake `claude` on `PATH` and a real HTTP stand-in for the floor.
- `local-cli-launcher-stop.test.ts`: `stop` with nothing running, with one and two CLIs running, twice, and after a visit that already reported.
- `claim-loop-failures.test.ts`: a register, a claim, or a launch and its event's fail that reject.
- `ended-agents.test.ts`, `liveness.test.ts`, `poll-loop.test.ts`, `stoppable.test.ts`: the pure rules.
- `vendor.test.ts`, `agent-command.test.ts`, `render-prompt.test.ts`, `run-process.test.ts`: running a CLI on the host.
- `testing.ts`: the fakes, exported as `@floor/agent-runner/testing`. Cluster-agent's Kubernetes tests use them.
