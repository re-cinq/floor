---
title: Agent file
description: The markdown file that defines an agent in a collection, its settings in the frontmatter and its prompt in the body.
sidebar:
  order: 2
---

An agent file is a markdown file in a [collection](/floor/specs/collection/), at `<line>/agents/<agent>.md` or, for a line folder in a group folder, `<group>/<line>/agents/<agent>.md`. Its frontmatter holds the agent's settings and its body is the agent's prompt.

The words MUST, MUST NOT, SHOULD and MAY are used as in [RFC 2119](https://www.rfc-editor.org/rfc/rfc2119).

A JSON Schema of the frontmatter is at [`/floor/schemas/agent.schema.json`](/floor/schemas/agent.schema.json).

## 1. The file

1. The file is named `<agent>.md`. The agent's id is the file name without `.md`.
2. The file MUST start with a line of `---`, then YAML, then a line of `---`. Without it the file is refused with `<agent>.md: missing the --- frontmatter block`.
3. Lines MUST end with a line feed. A file with Windows line endings or a byte order mark is refused with the same message.
4. Everything after the closing `---` line is the prompt, kept as written.

## 2. Frontmatter

<!-- generated:fields:agent -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `model` | string | no | The model the agent runs on. |
| `model_fallback` | string | no | The model a visit's run restarts on, once, when the agent CLI fails on `model`. Any vendor; its credential must be in the cluster's agent-secrets. |
| `image` | string | no | The container image the agent runs in. Required in a file that defines an agent. |
| `timeout_minutes` | integer above 0 | no | How long a visit may run, in minutes. Required in a file that defines an agent. |
| `tags` | list of string | no | Which cluster agents may run it. A cluster agent claims a visit only when it offers every tag. |
| `prices` | map of object | no | Model name to what it costs, for a model that reports tokens and no cost. |
| `config` | map of anything | no | Settings for the agent's pod. A key the floor does not know is kept and not acted on. |

<!-- /generated -->

1. A key not in this table MUST NOT appear. The file is refused with `<agent>.md: ✖ Unrecognized key: "<key>"`.
2. `image`, `timeout_minutes` and a prompt that is not empty are REQUIRED. The file is refused with `<agent> has no <field>, and a full agent definition needs a prompt, an image and timeout_minutes`.
3. A string value MAY name an environment variable as `${NAME}`. See [Placeholders](/floor/specs/placeholders/#3-environment-variables).
4. A host MAY accept keys of its own. A collection names them in `floor-collection.yaml` at its root, as `host_keys: [execution_mode, review_required]`. `floor-pipeline` and `floor-studio` also take each as `--host-key <name>`, and use both. The floor never reads them.
5. `model_fallback` MAY name a model of any vendor. ([validated by `agent-triple-fallback.test.ts:20`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/agent-triple-fallback.test.ts#L20)) The visit's run restarts on it once, from the start in a new pod, when the agent CLI exits with a code from 1 to 127 other than 124. ([validated by `sink-model-fallback.test.ts:31`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L31), [validated by `sink-model-fallback.test.ts:37`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L37), [validated by `sink-model-fallback.test.ts:43`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L43)) A timeout, a killed pod and a failed setup end the visit as they would without it. ([validated by `sink-model-fallback.test.ts:49`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L49), [validated by `sink-model-fallback.test.ts:55`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L55), [validated by `sink-model-fallback.test.ts:61`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L61)) The visit's deadline starts again with the second run, and the floor writes a `fallback` record on the visit. ([validated by `sink-model-fallback.test.ts:91`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L91), [validated by `sink-model-fallback.test.ts:67`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L67)) Counts the second run reports without naming a model are priced as the fallback model's. ([validated by `sink-model-fallback.test.ts:81`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-model-fallback.test.ts#L81)) The fallback model's key MUST be in `agent-secrets` under its family's key. ([validated by `agent-triple-fallback.test.ts:24`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/agent-triple-fallback.test.ts#L24)) It needs the ai-agent-subsystem v0.21.7 or later on the cluster.

### 2.1 Prices

Each entry of `prices` is the price of one model, by its name.

<!-- generated:fields:price -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `input_per_million` | number | yes | US dollars for a million input tokens. |
| `output_per_million` | number | yes | US dollars for a million output tokens. |
| `cache_read_per_million` | number | no | US dollars for a million tokens read from the cache. The input price when not stated. |
| `cache_write_per_million` | number | no | US dollars for a million tokens written to the cache. The input price when not stated. |

<!-- /generated -->

### 2.2 Config

<!-- generated:fields:config -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `skills` | list of string | no | Names of the skills the agent is given. |
| `skills_source` | URL | no | The address the pod downloads the agent's skills from, usually the host's skills service. Without it the pod asks the floor, which has no skills to give. |
| `mcp_servers` | list of object | no | The MCP servers the agent can call. |
| `disallowed_tools` | list of string | no | Tools the agent may not use. |
| `env` | map of string | no | Environment variables of the agent, as plain values. |
| `secrets` | list of object | no | Secrets of the agent, each an environment variable valued from a key of the Kubernetes Secret kept for the run's repository: `agent-secrets-<owner>-<name>-<hash>` in the agents' namespace, which the floor names and no agent file can choose. A run with no repository cannot have any. |
| `permission_mode` | `auto` or `bypass` | no | `bypass` (the default) lets the agent run any tool without asking. `auto` keeps the CLI's own permission checks, so in the pod, where nobody can answer, an action that needs approval is refused. |
| `max_turns` | integer above 0 | no | The most turns the agent takes in one visit. |
| `model_secret_key` | string | no | Which key in `agent-secrets`, the Kubernetes Secret in the agents' namespace, holds the model's API key. Without it, the key the install sets for the model's family is used. |
| `pod_resources` | object | no | The resources of the agent's container. With none, the cluster's default applies. |

<!-- /generated -->

An entry of `mcp_servers`:

<!-- generated:fields:mcp-server -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | The name the agent knows the server by. |
| `transport` | `stdio`, `http` or `sse` | yes | How the server is reached. `stdio` is a process the pod starts. `http` and `sse` are an address it calls. |
| `command` | string | no | `stdio` only, and required there. The command that starts the server. |
| `args` | list of string | no | `stdio` only. The command's arguments. |
| `url` | URL | no | `http` and `sse` only, and required there. The server's address. |
| `headers_secret` | string | no | The key in `agent-secrets`, the Kubernetes Secret in the agents' namespace, holding one whole header line, such as `Authorization: Bearer <token>`. |
| `visit_token` | object | no | `http` and `sse` only, and never beside `headers_secret`. The floor signs a token for each visit, naming the visit, its run and its repository, for the pod to present to the server as `Authorization: Bearer <token>`. The server verifies it with the keys the floor publishes at `/.well-known/jwks.json`. |
| `headers` | list of object | no | `http` and `sse` only. Headers sent to the server, each taking its value from a key in `agent-secrets`. |
| `env` | list of object | no | `stdio` only. Environment variables of the server's process, each taking its value from a key in `agent-secrets`. |

<!-- /generated -->

A `stdio` server MUST have a `command`, and any other a `url`. The floor says `a stdio server needs a command, any other a url`.

A server's `visit_token`:

<!-- generated:fields:gateway-token -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `audience` | string | yes | Who the token is for: the name the server expects to be called by, which it checks. |
| `scopes` | list of string | yes | What the token may do at the server, in the server's own words. |

<!-- /generated -->

A server MUST NOT have both `visit_token` and `headers_secret`. The floor says `visit_token and headers_secret each set the server's authorization: give one`. A `stdio` server MUST NOT have a `visit_token`. The floor says `visit_token is for an http or sse server`. A floor with no signing key refuses to brief a visit whose definition has one, see [Gateway tokens](/floor/reference/http-api/#gateway-tokens).

The cluster agent hands the token to the pod. It writes `Bearer <token>` into `agent-secrets` under the key `visit-<visit id>-gateway-token.<server name>`, and the visit's pod sends that value to the server as its `Authorization` header, as it would a `headers_secret`. A character of the server's name other than a letter, a digit, `-` or `_` is `_` in the key. The pod image needs no change. The key is removed when the visit ends.

Two servers of one definition that both have a `visit_token` MUST NOT have names that differ only in case or in characters other than letters and digits, such as `my-search` and `my_search`. The cluster agent then starts no pod for the visit, and its dispatch fails with an error naming both. The same happens, naming the server, when the floor's brief carries no token for a server that has a `visit_token`. The visit ends at its deadline.

The token is not renewed. It expires at the visit's deadline, or up to `timeout_minutes` later when the definition names a `model_fallback`, and the floor ends a visit at its deadline. A visit that runs again is a new visit and gets a new token.

An entry of `headers` or of a server's `env`:

<!-- generated:fields:secret-ref -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | The name of the header or environment variable. |
| `ref` | string | yes | The key in `agent-secrets`, the Kubernetes Secret in the agents' namespace, whose value it gets. |

<!-- /generated -->

An entry of `secrets`:

<!-- generated:fields:agent-secret -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `name` | string | yes | The environment variable the agent gets the secret as. |
| `ref` | string | yes | The key holding the value, in the Kubernetes Secret kept for the run's repository in the agents' namespace. |

<!-- /generated -->

A secret reaches the agent as an environment variable of its container. Its value is never in the agent file, and a run carries none: the pod reads it from a Kubernetes Secret when it starts.

That Secret is the one kept for the run's repository, in the agents' namespace. Its name is `agent-secrets-<owner>-<name>-<hash>` for the repository `host/owner/name`:

1. `<owner>-<name>` is the owner and the name in lower case, with every run of characters other than letters and digits written as one `-`, and cut so the whole name is at most 63 characters. ([validated by `repository-secret.test.ts:5`](https://github.com/re-cinq/floor/blob/main/apps/api/src/repository-secret.test.ts#L5), [validated by `repository-secret.test.ts:26`](https://github.com/re-cinq/floor/blob/main/apps/api/src/repository-secret.test.ts#L26))
2. `<hash>` is the first 16 hexadecimal characters of the SHA-256 of `host/owner/name` in lower case. It tells apart two repositories whose owner and name read the same, such as `acme/my_shop` and `acme/my-shop`. ([validated by `repository-secret.test.ts:13`](https://github.com/re-cinq/floor/blob/main/apps/api/src/repository-secret.test.ts#L13))

For `github.com/acme/shop` the Secret is `agent-secrets-acme-shop-c566806a55dcd4dd`. This prints the hash of a repository:

```sh
printf %s 'github.com/acme/shop' | shasum -a 256 | cut -c1-16
```

The floor names the Secret, from the run's repository alone, and an agent file MUST NOT try to: an entry has a `name` and a `ref`, and the floor refuses a definition whose entry has any other field. So the agent file of one repository cannot read the Secret of another, and none can read `agent-secrets`, which holds the model's key and each visit's tokens. ([validated by `agent-config.test.ts:45`](https://github.com/re-cinq/floor/blob/main/apps/api/src/agent-config.test.ts#L45), [validated by `sink-repository-secret.test.ts:21`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-repository-secret.test.ts#L21), [validated by `secrets-provider.test.ts:8`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secrets-provider.test.ts#L8))

Two entries MUST NOT have the same `name`, and a `name` MUST be an environment variable name: letters, digits and `_`, not starting with a digit. The floor refuses the definition otherwise. ([validated by `agent-config.test.ts:51`](https://github.com/re-cinq/floor/blob/main/apps/api/src/agent-config.test.ts#L51), [validated by `agent-config.test.ts:37`](https://github.com/re-cinq/floor/blob/main/apps/api/src/agent-config.test.ts#L37))

A run with no repository has no such Secret. The floor gives no brief for a visit of it whose definition names secrets, and no pod starts. ([validated by `sink-repository-secret.test.ts:39`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink-repository-secret.test.ts#L39))

The floor does not read the Secret's values, and does not check that a key exists before a run. When the Secret or the key is missing, the pod cannot start and the visit fails. Set every key an agent names before its first run.

#### Setting a repository's secrets

A key of the Secret is set and removed through the floor's API, by whoever holds the floor's service token (Lore, for one, on a repository's Settings page), and by no one else ([validated by `repository-secrets.test.ts:170`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L170), [validated by `repository-secrets.test.ts:132`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L132), [validated by `repository-secrets.test.ts:100`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L100), [validated by `repository-secrets.test.ts:332`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L332)):

```sh
curl -X PUT "$FLOOR_API_URL/repository-secrets/keys/npm-token" \
  -H "Authorization: Bearer $FLOOR_SERVICE_TOKEN" -H 'Content-Type: application/json' \
  -d '{"repo": "github.com/acme/shop", "value": "<value>"}'
```

`GET /repository-secrets?repo=github.com/acme/shop` answers the Secret's name and, for each cluster, the keys the floor has set there, the changes still on their way and the ones that failed. `DELETE /repository-secrets/keys/npm-token?repo=github.com/acme/shop` removes a key. ([validated by `repository-secrets.test.ts:145`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L145), [validated by `repository-secrets.test.ts:122`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L122), [validated by `repository-secrets.test.ts:294`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L294), [validated by `repository-secrets.test.ts:110`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L110), [validated by `repository-secrets.test.ts:116`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L116), [validated by `repository-secrets.test.ts:160`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L160))

1. The floor MUST NOT answer a value, on any route. ([validated by `repository-secrets.test.ts:300`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L300))
2. The floor MUST NOT store a value it can read. It seals the value for each cluster with a key that cluster's agent makes anew at every start and keeps nowhere but in its memory, so a value sealed for an earlier start cannot be opened, and it stores only what it sealed. ([validated by `repository-secrets.test.ts:132`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L132), [validated by `sealing.test.ts:64`](https://github.com/re-cinq/floor/blob/main/apps/api/src/sealing.test.ts#L64), [validated by `sealing.test.ts:45`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/sealing.test.ts#L45), [validated by `secret-sync.test.ts:118`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L118))
3. What is sealed for one cluster, Secret and key MUST NOT open as another. ([validated by `sealing.test.ts:55`](https://github.com/re-cinq/floor/blob/main/apps/api/src/sealing.test.ts#L55))
4. The cluster agent MUST NOT read a Secret to make a change: it sets a key with a patch that names that key alone, so the Secret's other keys stay as they are. ([validated by `repository-secrets.test.ts:34`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/repository-secrets.test.ts#L34)) It makes the Secret when the namespace holds none, and marks it as the floor's with the label `app.kubernetes.io/managed-by: floor`. ([validated by `repository-secrets.test.ts:42`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/repository-secrets.test.ts#L42))
5. The keys the floor answers are its own record of what it set and each cluster reported as made. ([validated by `repository-secrets.test.ts:116`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L116), [validated by `repository-secrets.test.ts:122`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L122)) A cluster agent MUST NOT tell the floor what a Secret holds, and the floor refuses a report that tries. ([validated by `secret-sync.test.ts:78`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L78), [validated by `repository-secrets.test.ts:360`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L360))
6. A Secret of that name that does not carry the label was made by someone else, by hand or by a tool that syncs Secrets from a store outside. The chart's admission policy has the cluster refuse the agent's write to it (`scripts/check-chart.sh` checks that the policy asks for the label), and the agent settles the change as failed, saying so. ([validated by `secret-sync.test.ts:126`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L126), [validated by `repository-secrets.test.ts:75`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/repository-secrets.test.ts#L75), [validated by `repository-secrets.test.ts:160`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L160))
7. The cluster agent MUST NOT write a Secret whose name does not start with `agent-secrets-`, and never `agent-secrets` itself, whatever the floor asks. ([validated by `repository-secrets.test.ts:82`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/repository-secrets.test.ts#L82))
8. A set reaches every cluster that is live and has reported a sealing key, and the answer names the clusters it did not reach as `skipped`. With none ready, the floor answers `409` and queues nothing. ([validated by `repository-secrets.test.ts:235`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L235)) A cluster it did not reach is told to remove the key, so the old value does not outlive the new one. ([validated by `repository-secrets.test.ts:188`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L188)) A delete reaches every cluster the floor has a record of, live or not, and waits for a cluster that is away. ([validated by `repository-secrets.test.ts:177`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L177), [validated by `repository-secrets.test.ts:244`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L244), [validated by `repository-secrets.test.ts:254`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L254), [validated by `repository-secrets.test.ts:151`](https://github.com/re-cinq/floor/blob/main/packages/store/src/repository-secrets.test.ts#L151))
9. A change is tried once: a settled change is not handed out again. A cluster agent that cannot make it says why, and the view shows it as failed on that cluster until the key is changed again. ([validated by `repository-secrets.test.ts:187`](https://github.com/re-cinq/floor/blob/main/packages/store/src/repository-secrets.test.ts#L187), [validated by `repository-secrets.test.ts:213`](https://github.com/re-cinq/floor/blob/main/packages/store/src/repository-secrets.test.ts#L213), [validated by `repository-secrets.test.ts:263`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L263), [validated by `repository-secrets.test.ts:160`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L160), [validated by `secret-sync.test.ts:126`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L126)) A value sealed before the agent restarted cannot be opened: the reason says to set the secret again. ([validated by `secret-sync.test.ts:118`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L118), [validated by `repository-secrets.test.ts:370`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L370))
10. Removing a cluster forgets its keys and changes, and revoking its token drops every value sealed for it. ([validated by `repository-secrets.test.ts:208`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L208), [validated by `repository-secrets.test.ts:216`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L216), [validated by `repository-secrets.test.ts:225`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L225))
11. A key takes letters, digits, `-`, `_` and `.`, and a value up to 64 KiB. ([validated by `repository-secrets.test.ts:283`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L283), [validated by `repository-secrets.test.ts:310`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/repository-secrets.test.ts#L310))

A change reaches a cluster within some seconds: the cluster agent asks the floor for its changes every 5 seconds. ([validated by `secret-sync.test.ts:157`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secret-sync.test.ts#L157))

This needs two things the chart installs unless `clusterAgent.manageRepositorySecrets` is `false`: `create` and `patch` on the Secrets of the agents' namespace in the cluster agent's Role, with no `get` or `list`, and an admission policy that lets the agent write only the Secrets the floor made. The policy needs Kubernetes 1.30 or later. With the value off, the floor refuses every set, and you make the Secret yourself in the namespace the agents run in:

```sh
kubectl -n <agents namespace> create secret generic agent-secrets-acme-shop-c566806a55dcd4dd \
  --from-literal=npm-token=<value>
```

The secrets are on the visit's `Agent`, not on the recipe, so visits of two repositories that run the same settings still share one recipe. ([validated by `agent-triple-secrets.test.ts:25`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/agent-triple-secrets.test.ts#L25))

This needs an ai-agent-subsystem that reads `secret` on a secrets entry, which is v0.23.0 or later. An older one ignores it and would read the key from `agent-secrets`, so the cluster agent MUST refuse the visit, before it writes anything, on a cluster whose subsystem names an older version or none. The visit then fails with that reason, without waiting for its deadline. ([validated by `kube-launcher.test.ts:70`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/kube-launcher.test.ts#L70), [validated by `kube-launcher.test.ts:80`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/kube-launcher.test.ts#L80), [validated by `secrets-subsystem.test.ts:13`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/domain/secrets-subsystem.test.ts#L13))

The cluster agent MUST create an Agent that names secrets with strict field validation, so a cluster whose CRDs are older than v0.23.0 and have no `secret` field refuses the Agent instead of storing it without one. ([validated by `agent-resources.test.ts:47`](https://github.com/re-cinq/floor/blob/main/apps/cluster-agent/src/kube/agent-resources.test.ts#L47))

An agent can print what is in its environment. Give it only the secrets its work needs, and prefer a token that can do little.

`pod_resources`:

<!-- generated:fields:pod-resources -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `requests` | object | no | What the pod asks for. |
| `limits` | object | no | What the pod may not exceed. |

<!-- /generated -->

`requests` and `limits` each take:

<!-- generated:fields:resource-quantities -->

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `cpu` | string | no | A Kubernetes quantity, such as `500m`. |
| `memory` | string | no | A Kubernetes quantity, such as `2Gi`. |
| `ephemeral-storage` | string | no | A Kubernetes quantity, such as `6Gi`. |

<!-- /generated -->

## 3. The prompt

The prompt is plain text. `{name}` in it is filled in the agent's pod when the agent starts, from the values the visit was given when it opened, as described in [Placeholders](/floor/specs/placeholders/#2-prompt-placeholders).

An agent says how its visit ended on a line of its own in its last reply.

| The agent's last reply has | The visit's outcome |
| --- | --- |
| A line `LORE_NODE_RESULT: <outcome>`, where the outcome is one the station lists, or `failed` | That outcome |
| A line `LORE_NODE_RESULT: {"outcome": "<outcome>", "produced": {"<name>": "<text>"}}` | That outcome, and each named `value` the station produces |
| A `LORE_NODE_RESULT:` line with anything else | `failed` |
| No such line, and a last verdict of `REVIEW_RESULT: CHANGES_REQUESTED` | `changes_requested`, or `failed` when the station does not list it |
| No such line, and a last verdict of `REVIEW_RESULT: APPROVED` | `success`, or `failed` when the station does not list it |
| None of these | `success`, or `failed` when the station sets `result_required` |

Every value of `produced` MUST be text. A value that is not text (a number, a list, an object, `true`, `null`) under a `value` the station produces fails the visit, and the error names it: `produced review_mode is 3, not text`. ([validated by `sink.test.ts:290`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L290)) The error is cut to its first 300 characters. ([validated by `sink.test.ts:294`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L294)) Under a name the station does not produce, it is dropped. ([validated by `sink.test.ts:300`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L300)) A list for a fan-out is a JSON array written as text, such as `"topics": "[\"billing\", \"search\"]"`.

In the JSON result line, `extras` is read in place of `produced` when the line has no `produced`. ([validated by `agent-verdict.test.ts:33`](https://github.com/re-cinq/floor/blob/main/packages/assembly-lines/src/agent-verdict.test.ts#L33)) The two are never merged.

A visit whose last reply has no `LORE_NODE_RESULT:` line is `failed` when a `file` the station produces was not written, and the error names the file. ([validated by `sink.test.ts:268`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L268)) This holds even when a `REVIEW_RESULT:` line is there. ([validated by `sink.test.ts:280`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L280)) It does not apply to a produce with `from: output`. ([validated by `sink.test.ts:304`](https://github.com/re-cinq/floor/blob/main/apps/api/src/routes/sink.test.ts#L304))

The last `LORE_NODE_RESULT:` line wins. The line MUST start with it, so a prompt can mention the marker inside a sentence.

## 4. Extensions

A file named `<agent>.extra.md` adds to an agent the host ships.

1. It has no frontmatter. The whole file is text.
2. Its text is added to the end of the shipped agent's prompt, after an empty line.
3. The host MUST ship an agent of that name. If not, the file is refused with `an extension needs a shipped agent, and nothing ships <agent>`.
4. An agent MUST NOT have both `<agent>.md` and `<agent>.extra.md` in one collection. The extension is refused with `<agent> is already set by <path>`. A file in an earlier listed group is left out when a later listed group holds a file for the same agent. See [Layout](/floor/specs/collection/#1-layout).

## 5. Example

<!-- generated:example:starter/write-note/agents/note-writer.md -->

````markdown title="write-note/agents/note-writer.md"
---
model: claude-sonnet-5-5
image: ${AGENT_IMAGE}
timeout_minutes: 10
config:
  max_turns: 10
---
Write one short sentence about {topic} into the file {note_path}. Do nothing else.

When the file is written, end your reply with this line on its own:

LORE_NODE_RESULT: success
````

<!-- /generated -->

## 6. Limits

- `config` is checked by the floor when the collection is applied, not by `floor-pipeline lint`. A `pod_resources` value that is not a Kubernetes quantity passes lint and is refused on apply.
- An agent file cannot set repository variants. They are set on the floor with `PUT /agent-definitions/{id}`, and applying a collection keeps them.
