# Definitions

A station and an agent definition are the two definitions a line's node leads to: a station says what work is done, and an agent definition says how the model that does it is configured. This spec says what each one is, how each is versioned, what a visit runs of them, how a repository's variant of an agent definition is picked, and what is refused when one is written or deleted. The design page [api_sketch](../../docs/api_sketch.md) lists their routes, and [assembly_run_storage](../../docs/assembly_run_storage.md) says how a visit resolves them when it opens. What a station declares and what a visit fixes when it opens are in [station-contract](../station-contract/spec.md), and how a dispatch is claimed by tags is in [dispatch](../dispatch/spec.md).

## Stations

- A station has one of the kinds `agent`, `service` and `human`, and only a station of the agent kind names an agent definition.
- The floor keeps a station's description and acts on nothing in it, and putting a station whose description alone changed stores the new words on the version the station already has.

## Agent definitions

- An agent definition holds what an agent station runs: a model, a prompt, an image, a timeout, tags, the settings of the pod and the prices of its models.
- An agent definition without a prompt, an image or `timeout_minutes` is refused.
- `POST /agent-definitions` answers a refused body with 400, the detail `invalid agent_definition "<id>" body` and a list of every error.
- An agent definition with a `stdio` MCP server that has no `command`, or with any other MCP server that has no `url`, is refused.
- An agent definition with an MCP server that has both `visit_token` and `headers_secret`, or with a `stdio` MCP server that has a `visit_token`, is refused.
- An agent definition is refused when an entry of its `secrets` has a field other than `name` and `ref`, when two entries have the same `name`, or when a `name` is not an environment variable name.
- An agent definition whose `pod_resources` holds a value that is not a Kubernetes quantity is refused.
- A key of `config` that the floor does not know is kept and not acted on.
- A key of a definition's body that the floor does not know is dropped, and the body is not refused for it.

## Versions

- Every version of a station and of an agent definition is named by the hash of its content, and a version the floor holds never changes or goes away.
- Putting a definition with new content makes a new version, which becomes the latest, and putting the same content twice changes nothing.
- A new version of an agent definition makes no new version of a station that names it.
- `GET /stations/{id}` and `GET /agent-definitions/{id}` answer the latest version, and the routes under `versions` answer every version or the one a hash names.

## What a visit runs

- A visit of an agent station runs the latest version of the agent definition its station names, as that definition is when the visit opens.
- A version that is put after a visit opened changes nothing of what that visit recorded.
- A visit of an agent station whose agent definition does not exist is refused with `no agent definition "<id>"`, and that message is the reason of the run's `error`.
- The agent definition version a visit records names the version and not the variant laid over it, so visits of two repositories can record one version and run different settings.

## Repository variants

- An agent definition can hold a variant for one repository, which is set with `PUT /agent-definitions/{id}`.
- When a run has a repository and the agent definition has a variant for it, the visit runs the variant laid over the definition's settings by field, by key of `config` and by model of `prices`.
- A run with no repository picks no variant and runs the definition's own settings.
- Putting a new version of an agent definition, as applying a collection does, keeps the repository variants the floor holds for it.

## Tags

- The tags of an agent definition say which cluster agents may run its visits.

## Deleting

- `DELETE /stations/{id}` archives the station and keeps every version a visit references.
- `DELETE /agent-definitions/{id}` archives the agent definition, and answers 409 while the latest version of a station references it.
