# @floor/cluster-agent

The only process in one deployment that talks to that cluster's Kubernetes API. It claims `station_run.dispatch` and `station_run.abort` events from the Floor by tag. A dispatch becomes an Agent of the [ai-agent-subsystem](https://github.com/re-cinq/ai-agent-subsystem) running a recipe (an AgentDefinition + Station) shared by every visit with the same settings. An abort deletes that Agent. See [docs/assembly_run_storage.md](../../docs/assembly_run_storage.md), "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod".

## Where this fits

There is one per cluster. It links none of floor's server packages. Its claim loop is [`@floor/agent-runner`](../../packages/agent-runner/README.md), which claims from the queue over HTTP, so a floor can drive several clusters by tagging agent definitions differently and never itself knows what a pod is.

It creates and deletes the subsystem's resources and opens no watch on an Agent. What the pod does comes back to the api's own sink, not through here. The one thing this agent says about a visit is that its Agent ended and no report came: once a minute it lists the Agents and fails such a visit (see "An Agent that ended without its visit reporting").

See [the map](../../README.md) for where the pod's work rejoins the walk.

## Ported from lore

Source: `apps/cluster-agent/src/{lib/k8s-errors,lib/poll-loop→libs/shared, outbound/kube-clients,outbound/kube-agent-api,outbound/kube-token-provisioner}.ts` in the lore monorepo, Apache 2.0, same organisation.

- `lib/k8s-errors.ts` is verbatim, generic apiserver error classification.
- `poll-loop.ts` (now in `@floor/agent-runner`) is verbatim, the tick/backoff/sleep skeleton.
- `kube/clients.ts` is a trimmed `kube-clients.ts`. `loadKube`'s env-driven choice between in-cluster, a named kubeconfig and the default kubeconfig is kept, since a dev machine on minikube (docs/dev_loop.md) and a real cluster need exactly that choice.
- `kube/agent-resources.ts` is the create/delete pattern of `kube-agent-api.ts` (`KubeAgentApi`), generalised from one CR to the triple.
- `kube/secret-writer.ts` is the read-modify-replace-with-retry pattern of `kube-token-provisioner.ts` (`KubeSecretKeyWriter`). The token-minting half of that file (the GitHub App JWT exchange) is not here, because a git credential is never this agent's to hold. The writer runs the mutations of one Secret one after another within the process, since the visits of one claim tick are dispatched and aborted together and all write `agent-secrets`; the retry on a 409 is left for a writer outside the process.
- `claim-loop.ts` (now in `@floor/agent-runner`) takes the shape only (idle backoff, never throw inside a tick, poll forever). The dispatch/abort handling is new, since lore dispatches straight from its own database row, not an HTTP-claimed event.

## What is new, and the judgement calls in it

### The launcher

The claim loop in `@floor/agent-runner` never touches Kubernetes. It calls an `AgentLauncher` and an optional `RecipeHolder`, both described in [its README](../../packages/agent-runner/README.md). `kube/kube-launcher.ts` is the Kubernetes launcher: it writes the visit's token and gateway tokens into the agents secret, applies the recipe and Agent, on abort deletes the Agent and its token keys (the recipe stays for the sweep, since other visits may run it), and maps finished `floor-<visitId>` Agents to their visits. `kube/kube-recipe-holder.ts` is the Kubernetes recipe holder: it applies the pushed recipes, checks that the latest is held, and sweeps. `LocalCliLauncher` in the same package runs agents on the host instead.

`domain/agent-triple.ts` maps a visit's resolved needs onto the three subsystem custom resources, a recipe and an Agent. Every field traces to a row of the mapping table in `docs/assembly_run_storage.md`, "The agent kind runs on the ai-agent-subsystem, with no code of ours in the pod", or the subsystem's own CRD reference (`ai-agent-subsystem/website/.../reference/crd-*.md`), with five exceptions.

1. **A recipe per settings, an Agent per visit.** The AgentDefinition and Station hold only what the visit's settings decide: model, prompt, tools, skills, MCP servers, the model's secret, the definition's own env, image, pod resources, and its `timeoutMinutes` as the Station's deadline. The deadline is not the minutes the visit has left, which differ for every visit. Both are named `floor-<12 hex>` after a hash of that content. The settings are the agent definition's latest version merged with the run's repository variant, so a new version or a changed variant is a new recipe, and every visit that runs the same settings shares one. The one exception is a definition with an MCP server that asks for a gateway token: the server's `headers_secret` names the key holding that visit's token, the subsystem takes MCP servers from the recipe alone, and so each such visit has a recipe of its own, which the sweep removes after it (see "Gateway tokens"). A recipe is created only when absent (a 409 is the one already there). What belongs to the visit rides on its Agent, `floor-<visitId>`, which ai-agent-subsystem v0.15.0 lays over the recipe: the repos to clone, the conversation, the sink and file uploads under the visit's token, and the git identity of a visit that writes (a variable the definition sets itself wins). The Agent is created labelled `agents.re-cinq.com/station` and `agents.re-cinq.com/agent-definition` with its recipe's name. Before v0.15.0 a whole triple was minted per visit, because a shared AgentDefinition would have been one visit stale on the branch or the conversation.
2. **The conversation contract is the subsystem's own**, read from its source. It restores with `GET {source}/{id}` and saves with `POST {source}/{pin}`, and hands `pin` to the agent as its session id, which must be a uuid. So `source` is the floor's `/conversations`, `pin` is the visit id, and `id` is the id of the earlier visit being continued. A station that continues saves its first round too, or its second would have nothing to restore.
3. **A `headers_secret` holds a header, not a token.** The subsystem reads the secret as `Name: value` lines and silently drops a line with no colon, so the visit token is written as `Authorization: Bearer <token>`. The same secret authorises the sink, file downloads, file uploads and the conversation archive. An MCP server's `headers_secret` is read differently: its value is the `Authorization` header's value, whole.
4. **The model's secret is this agent's to name** when the brief names none: `ANTHROPIC_API_KEY` for a `claude` model, and so on (`domain/model-secret.ts`). `FLOOR_MODEL_SECRET_KEYS` says what this cluster holds where that differs, such as `claude=CLAUDE_CODE_OAUTH_TOKEN` for a laptop running on a Claude subscription. The name must be a key that exists in `agent-secrets`. The pod's reference to it is not optional, so a wrong name is a pod that never starts.
5. **The agent's own secrets ride on the Agent, and a provider says where they are.** Before anything of a visit is written, the launcher asks its `SecretsProvider` (`domain/secrets-provider.ts`) for the secrets the definition names (`settings.secrets`). The answer is, for each, a Secret in the agents' namespace and a key in it, never a value, and it becomes the Agent's `secrets`. The recipe holds none of them, so repositories still share it. See [Where an agent's secrets come from](#where-an-agents-secrets-come-from).
6. **A prompt is told where things are.** Besides each value need under its own name, a prompt gets `{<name>_path}` for every file need, git need and file the station produces: its full path under `/workspace` (`promptParameters` in `@re-cinq/floor-assembly-lines`). With no repo cloned the agent's working directory is `/`, so a prompt that says `note.md` has the agent write somewhere the subsystem never looks. A prompt is also told which run it works for: `{run_id}`, `{line_id}` and `{node_id}`, the visit's assembly run, that run's assembly line, and the node of it this visit is a pass at. A value need of the same name wins, so an assembly line that hands its station a `run_id` of its own (the run that settled, say) is read as it was written.

### Where an agent's secrets come from

`SecretsProvider` has one method, `provide({ visitId, repositorySecret, secrets })`. It makes those secrets readable by the visit's pod and answers where each one is: the name of a Secret in the agents' namespace, and the key in it. The pod then reads them by `secretKeyRef`, which the kubelet resolves when the pod starts. A provider rejects when it cannot provide one, and the dispatch fails before a token is written or a pod is made.

A secret is only ever read from the Secret named. The launcher refuses a visit that names secrets, before it writes anything, unless the cluster's `agent-subsystem-versions` ConfigMap names ai-agent-subsystem v0.23.0 or later: an older controller ignores the name and reads the key from `agent-secrets` (`domain/secrets-subsystem.ts`). Such a refusal is a `LaunchRefused`: no other attempt can change it, so the claim loop dead-letters the dispatch with the reason and the floor fails the visit. And it creates such an Agent with strict field validation, so CRDs older than v0.23.0, which would drop the name, refuse the Agent (`kube/agent-resources.ts`).

`kubernetesSecretsProvider` is the one provider, and the default. The secrets are already in the cluster: keys of the Secret the floor names for the run's repository (`repositorySecret` in the brief, `agent-secrets-<owner>-<name>-<hash>`), which someone set through the floor, an operator made, or a tool syncs from a store outside. It answers those keys and reads nothing. The kubelet does the reading with the node's own access, so launching a visit needs no permission on that Secret.

A provider for a store the cluster cannot sync from would fetch the values, write them into a Secret whose name starts with `agent-secrets-`, and answer that. The subsystem gives a pod keys of no other Secret. Pass it to `KubeLauncher` as `secretsProvider`. Nothing selects a provider from the environment yet, because there is one.

### Making and changing a repository's Secret

Beside the claim loop runs the secret sync (`domain/secret-sync.ts`), every 5 seconds, when the chart turned it on (`FLOOR_REPOSITORY_SECRETS=1`, from `clusterAgent.manageRepositorySecrets`). It is how a secret someone set through the floor's API reaches the cluster.

- **It reports its sealing key.** At its first round and every minute after, it tells the floor the public key values are sealed for. The key pair is made when the process starts and the private half is held in memory alone (`domain/sealing.ts`).
- **It makes the queued changes.** It reads its unsettled changes from the floor, opens each sealed value, and sets or removes the key (`kube/repository-secrets.ts`) with a merge patch that names that key alone. A Secret that is not there is made, labelled `app.kubernetes.io/managed-by: floor` and annotated with its repository.
- **It reads no Secret.** Its Role grants `create` and `patch` on Secrets and no `get` or `list` beyond `agent-secrets`, so it cannot tell the floor what a Secret holds, and a fault in it cannot leak one. The floor keeps its own record of the keys it set.
- **It settles every change,** as made or as failed with a reason for a person: the cluster refused the write because the Secret was made outside the floor, the value was sealed before this agent restarted, the apiserver failed. A change is never tried twice, and a failed open never puts the cipher's words in the floor's records.
- **It writes two kinds of Secret only.** `agent-secrets`, as before, and a Secret named `agent-secrets-…` that the floor made. The agent refuses any other name before the cluster is asked, and the chart's admission policy refuses it again in the API server, whatever the agent does.

### The idle backoff and the liveness log

The loop rests 5 seconds after finding nothing, however long nothing keeps coming, so an agent station on an idle cluster is claimed within 5 seconds of being queued. `FLOOR_CLAIM_IDLE_MS` changes the rest. `FLOOR_CLAIM_MAX_IDLE_MS` gives it a ceiling to double up to while nothing comes, for an install that would sooner ask the floor less often than start promptly. The chart sets them from `clusterAgent.claimIdleMs` and `clusterAgent.claimMaxIdleMs`. A value that is not a whole number of milliseconds from 1 to 2147483647 stops the agent at start with an error naming the variable; unset or empty keeps the default.

Otherwise this agent logs only on error, on stop, and on a fatal crash, which after hours of quiet traffic reads the same as wedged. So every tick, `[cluster-agent] alive, ...` says what that tick last claimed, or that it found nothing. The line is rate-limited to once a minute (`liveness.ts` in `@floor/agent-runner`), so the idle rest, much shorter than a minute, never floods the log.

### Stopping

On SIGTERM or SIGINT the agent stops claiming. An idle sleep is cut short, and a dispatch already in flight is finished and acked before the loop returns. Then the health server closes and the process exits with code 0. The chart gives the pod 60 seconds for that, and every request to the Floor gives up after 30.

### Abort on every end

The claim loop widens `station_run.abort` beyond what `docs/assembly_run_storage.md` states. There, only `cancel` triggers it. Here abort means "release this visit's cluster resources" and fires on every visit's end, because nothing else tells this agent when a visit reports successfully. The pod's own supervisor posts straight to the Floor's sink, never through this agent. Without the widening the visit's Agent and its secret key would never be reclaimed on the common path. It is flagged for confirmation in the same file. An abort deletes the Agent only, because its recipe may be running other visits.

### The sweep

At most every ten minutes, after a tick's dispatches and never beside one, the loop sweeps. It first deletes the finished (Succeeded or Failed) `floor-<visitId>` Agents older than a day, whose abort was lost. A visit reports long before that, and ten such Agents from 2026-10-02 on were still there on 10-30. It then removes the recipes no Agent runs any more (`domain/recipe-sweep.ts`): the floor's Stations no Agent's `stationRef` names, then the floor's AgentDefinitions no remaining Station names. A recipe younger than ten minutes is kept, its first Agent possibly not made yet.

The floor's own are those labelled `floor.re-cinq.com/recipe`, and the unlabelled `floor-<uuid>` triples of earlier releases, which the same sweep clears once their Agent is gone. Nothing else in the namespace is touched. A sweep that fails is logged and tried at the next one. The Role grants `list` on the three kinds for it.

### An Agent that ended without its visit reporting

A visit's outcome reaches the floor only when the pod's supervisor posts the event that ends it to the visit's sink. A supervisor that exits before that event is delivered (it flushes its queue for a bounded time) leaves an Agent in phase `Succeeded` or `Failed` and a visit that stays open until its deadline, which is the agent definition's whole timeout.

So once a minute, after a tick's dispatches, the loop lists the Agents (`AgentResourcesApi.agents`) and, for each `floor-<visitId>` Agent that has been finished for a grace of two minutes, fails the visit as that visit: with the visit's own token, read back from the key its dispatch wrote in `agent-secrets`, the floor client's `failEnded` posts to `POST /station-runs/{visitId}/sink` the lifecycle event a supervisor posts for a failed agent, with the reason `the agent ended (<phase>) and its report never arrived`. `ended-agents.ts` in `@floor/agent-runner` decides which Agents are due. The Agent's `status.failureReason` and `status.exitCode` are read with its phase and passed on, so the reason can say why the pod ended ([validated by lists an Agent whose status has failureReason DeadlineExceeded and exitCode 137 with both](src/kube/agent-resources.test.ts#L217), [validated by lists a Failed visit Agent with its failureReason BackoffLimitExceeded and exitCode 137](src/kube/kube-launcher.test.ts#L153), [validated by fails Failed agents with reason DeadlineExceeded and exit code 137, with BackoffLimitExceeded only, with exit code 137 only, and with neither, each with what it has](../../packages/agent-runner/src/claim-loop-launcher.test.ts#L89)).

- **Always failed, never succeeded**, even for phase `Succeeded`. The phase says the pod exited 0. It does not say the agent's result and the files it produced reached the floor, and a success made up here could carry a run on with missing output. A failure lets the line's own retry edge run the visit again.
- **No token, no report.** An Agent's name proves nothing: whoever may create Agents in the namespace can name one `floor-<visitId>` after any visit. So the name only says which key to look for. A visit is failed only when `agent-secrets` holds `visit-<visitId>-token`, which this agent writes at the visit's dispatch and removes at its abort, and the post is made with that token, which the floor accepts for that visit and no other (403 otherwise). A finished Agent with no such key gets no report, now or later. The service token is not used for this. Labels on the Agent are not relied on, since whoever creates an Agent sets its labels.
- **A visit that reported is untouched.** The floor answers 409 for a visit that already has a report, and that answer is taken as done. So is a 404, and a 401 or 403: a visit token runs out at the visit's deadline, when the floor fails the visit itself. A report that arrives while the floor still holds the first one unprocessed is dropped by the floor, which keeps one report per visit.
- **Once per Agent per process.** A visit the floor took or refused is remembered by its Agent's name until the Agent is gone, and not posted again. After a restart each finished Agent still there is posted once more and answered 409. A floor that cannot be reached is told at the next check, and the visits are posted one at a time.
- **Finished since when:** the Agent's `status.completedAt` when the status carries one. Otherwise the time this process first saw the Agent finished, so the grace then starts at that sighting.
- **Nothing new is trusted.** The floor gained no route and no credential gained a right: a visit token could always post its own visit's end. The failure then travels the usual way: the floor posts the visit's `station_run.abort`, and this agent deletes the Agent and its secret keys.

`FLOOR_ENDED_AGENT_GRACE_MS` changes the grace and `FLOOR_ENDED_AGENT_CHECK_MS` how often the Agents are listed, both in milliseconds: 120000 and 60000 when unset, and refused at start like the rest. The grace is longer than the minute a supervisor may take to flush its last events at exit, so a report still on its way arrives first. With the check every minute, a lost report is settled within about three minutes of the Agent finishing. The check costs one `list` of Agents a minute, and one `get` of `agent-secrets` when a visit is due, both of which the Role already grants.

### Git credentials

A `git` need gets no credential from this agent, read or write. The Agent it creates carries the visit's token and the Floor's address as the subsystem's `git_credential` and `git_credential_url` parameters (`domain/agent-triple.ts`), and git in the pod asks the Floor when it authenticates. The secret keys this agent writes for a visit are the visit's own token and its gateway tokens, and none is a git credential.

### Gateway tokens

An MCP server whose settings carry `visitToken` asks for a gateway token: a JWT the floor signs for the visit, which the server verifies with the floor's published keys. The brief carries one for each such server in `serverTokens`, by the server's name. It is not the visit token, which the pod presents to the floor itself.

On a dispatch the agent writes each into `agent-secrets` under `visit-<visitId>-gateway-token.<server name>`, a character of the name other than a letter, a digit, `-` or `_` written as `_` (`domain/gateway-token-keys.ts`). The value is `Bearer <token>` with no header name and no newline, because the subsystem sends an MCP server's `headers_secret` as the value of its `Authorization` header (`headerCredentials` in its `crds/mcp_server.d`, and "Connect MCP servers" in its docs). The server's entry in the recipe gets that key as its `headers_secret` and loses its `visitToken`, which is no field of the subsystem's. The pod image needs no change, and the token is in no parameter and in neither resource.

A cluster can also send one of these tokens to the skills source. With `FLOOR_SKILLS_TOKEN_SERVER` (the chart's `clusterAgent.skillsTokenServer`) set to a server's name, the recipe of an agent that asks that server for a gateway token names the same key as `skills_source_authorization_secret`, and the subsystem's init sends its value as the `Authorization` header of each skill download (ai-agent-subsystem v0.21.8). The skills source can then verify the token as the MCP server does and learn the run and its repository. An agent that does not ask that server for a token, and every agent of a cluster with the setting empty, downloads its skills with no credential, as before.

The keys of one visit are written in one replace of everything under `visit-<visitId>-gateway-token.` (`replaceKeys` in `kube/secret-writer.ts`), so a dispatch delivered again holds its newest brief's tokens and nothing of an earlier one. An abort removes them with the visit's token. A token is never renewed here: it expires at the visit's deadline, and a node that runs again is another visit, with another id, other keys and a newly signed token.

Three things fail a dispatch before any key is written or any resource made, each naming the server. As with any dispatch that throws, the event is tried again and then dies with that error, and the floor ends the visit at its deadline:

- A server asks for a token and the brief carries none for it, as an api older than this agent would send.
- Two asking servers have names that give one key, such as `my search` and `my_search`.
- Two asking servers have names whose keys the subsystem would put in one pod variable, such as `my-search` and `my_search`, or `Search` and `search`. It names a variable after the key in upper case with every other character as `_`.

A recipe pushed before any visit has no visit's key to name. Its asking server names `no-visit-gateway-token.<server name>`, a key nothing writes, so a pod someone starts from that recipe by hand never starts, where it would otherwise call the server with no token.

### The pod's environment

A pod is told what is true of every pod of its kind (`domain/pod-environment.ts`), so no agent definition has to say it. A visit with write access to a repository commits as `Floor Agent`, through git's own `GIT_AUTHOR_*` and `GIT_COMMITTER_*` variables. A Gemini pod trusts its workspace through `GEMINI_CLI_TRUST_WORKSPACE`, without which Gemini's CLI stops with nobody to ask. What the agent definition's `env` sets wins.

An agent definition's `pod_resources` reaches this agent in the brief's settings as `podResources` and becomes the `resources` of the pod's `agent` container. When unset, the container carries none and the subsystem's default applies. A definition with no `model` gets no model secret, since the family is read from the model's name. A `model_fallback` adds its own family's key beside the model's, and is part of the recipe.

## Not ported

Everything that watches Agent CRs for terminal status (`events/listeners/k8s-watch.ts`, `agent-reporting.ts`) has no counterpart. The plan's pods report through their own sink, so this agent opens no watch on what it creates and never reads an outcome from an Agent. It lists them once a minute only to fail a visit whose Agent ended with no report. Pod-log tailing is not ported either, because logs reach the Floor through the same sink.

## Pushed recipes

The agent registers with the floor under `FLOOR_CLUSTER_ID` every minute and offers `cluster:<id>` beside its tags. It registers its build (`FLOOR_BUILD_SHA`) and the agent subsystem's release and CLI pins, read from the `agent-subsystem-versions` ConfigMap in `FLOOR_SUBSYSTEM_NAMESPACE` (default: the agents namespace). `kube/subsystem-versions.ts` reads them, and gives null when it cannot, never a failed register. It also registers the subsystem's model catalog: the `status` of the `ModelCatalog` named `default` in the same namespace (`kube/model-catalog.ts`), which says which models the cluster's keys or Foundry deployments can run. A catalog it cannot read, or one the subsystem has switched off, is sent as null. The chart's subsystem Role grants `get` on that one ModelCatalog.

Its own `agent_definition.changed` events push the latest version's recipes ahead of any visit (`domain/pushed-recipe.ts`), labelled `floor.re-cinq.com/definition` and annotated with the version, the variant, the floor body and the time of the push. A recipe that is there already, because a visit made it first or an earlier version is put back, is marked in place (a merge patch). The agent watches those recipes (`kube/recipe-watch.ts`) and posts what kube holds as `agent_definition.reported`, so a hand edit becomes the floor's newest version. The sweep keeps the newest pushed recipe of each agent definition and variant, though no Agent runs it yet. The Role grants `watch` and `patch` for it. See docs/assembly_run_storage.md, "Distribution and presence".

## Tests

The tests cover:

- the pure CR-mapping table (`domain/agent-triple.test.ts`)
- where a visit's gateway tokens go and what refuses them (`domain/gateway-token-keys.test.ts`)
- the two Kubernetes IO seams against a fake client (`kube/agent-resources.test.ts`, `kube/secret-writer.test.ts`)
- the claim loop's dispatch/abort/backoff behaviour against a fake Floor client (`claim-loop.test.ts`, which also covers the liveness log's once-a-minute rate limit)
- which finished Agents are due a failed report, that the loop posts each once under the visit's own token, and none for a visit it holds no token for (`claim-loop-ended.test.ts`, `kube/secret-reader.test.ts`)
- that a bad loop timing stops the started agent with exit 1 and a fatal line naming the variable, before it touches the cluster (`index.test.ts`, run against the built `dist/index.js`)
- which listed Agents `KubeLauncher.ended()` returns, and the token it reads (`kube/kube-launcher.test.ts`); the body `KubeRecipeHolder` holds (`kube/kube-recipe-holder.test.ts`)

The loop's own rules, through a fake launcher, are tested in `@floor/agent-runner`, whose fakes these tests share (`@floor/agent-runner/testing`).
