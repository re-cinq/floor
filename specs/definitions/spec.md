# Definitions

A station and an agent definition are the two definitions a line's node leads to: a station says what work is done, and an agent definition says how the model that does it is configured. This spec says what each one is, how each is versioned, what a visit runs of them, how a repository's variant of an agent definition is picked, and what is refused when one is written or deleted. The design page [api_sketch](../../docs/api_sketch.md) lists their routes, and [assembly_run_storage](../../docs/assembly_run_storage.md) says how a visit resolves them when it opens. What a station declares and what a visit fixes when it opens are in [station-contract](../station-contract/spec.md), and how a dispatch is claimed by tags is in [dispatch](../dispatch/spec.md).

## Stations

- A station has one of the kinds `agent`, `service` and `human`, and the floor reads the agent definition a station names only for a station of the agent kind.
- The floor keeps a station's description and acts on nothing in it, and putting a station whose description alone changed stores the new words on the version the station already has.
- A station body must hold `kind`, `outcomes`, `needs` and `produces`, and a body that lacks one of them is refused, so the floor assumes no outcome for a station that declares none.
- A produce is of the kind `value` or `file` and never `git`, a produce with `from: output` must be a `file` with no `path`, and an `enum` is for a `value` produce only and may not be empty, hold an empty value or repeat a value.
- A station body is refused when its `outcome_descriptions` name anything but the station's outcomes and `failed`, or when a need sets both `fresh` and `collect`.
- The check of a station body accepts an agent station that names no agent definition, a human station that names one, two needs or two produces of the same name, an outcome listed twice and an empty outcome.
- A visit of an agent station that names no agent definition is refused when it opens with `agent station has no agent_definition`, and its run settles as `error`.
- Of two produces of one name, the last declared gives the item its kind.

## Agent definitions

- An agent definition holds what an agent station runs: a model, a prompt, an image, a timeout, tags, the settings of the pod and the prices of its models.
- An agent definition without a prompt, an image or `timeout_minutes` is refused.
- `POST /agent-definitions` answers a refused body with 400, the detail `invalid agent_definition "<id>" body` and a list of every error.
- An agent definition with a `stdio` MCP server that has no `command`, or with any other MCP server that has no `url`, is refused.
- An agent definition with an MCP server that has both `visit_token` and `headers_secret`, or with a `stdio` MCP server that has a `visit_token`, is refused.
- An agent definition is refused when an entry of its `secrets` has a field other than `name` and `ref`, when two entries have the same `name`, or when a `name` is not an environment variable name.
- An agent definition whose `pod_resources` holds a value that is not a Kubernetes quantity is refused.
- A key of `config` that the floor does not know is kept and not acted on.
- A key the floor does not know is dropped at the top of a definition's body, in its settings, in a variant and in a price, and the body is not refused for it, while such a key inside `pod_resources`, inside its `requests` or `limits`, or inside the `visit_token` of an MCP server refuses the body.
- A put of a station or an agent definition that is refused answers 400 with the detail `invalid <kind> "<id>" body` and a list of every error, as a post does, and stores nothing.
- The `timeout_minutes` of an agent definition must be a whole number above 0, and a price may not be negative.
- A body that a cluster reports with `agent_definition.reported`, and that is no version the floor holds of that agent definition, is stored as its latest version when it passes the check that a put makes, and makes no version when it fails it. ([validated by adopts config.warm_pool, a key the floor does not know, reported by east as reviewer's latest version](../../apps/api/src/routes/clusters.test.ts#L127), [validated by keeps the put version of reviewer latest and holds east's body with $problem](../../apps/api/src/routes/clusters.test.ts#L148))
- A `POST` of a station or an agent definition under an id that exists stores a new version as a put does, and answers 201.

## Versions

- Every version of a station and of an agent definition is named by the hash of its content, and a version the floor holds never goes away and never changes in anything that hash covers. ([validated by stores the description Reviews the PR on a body that differs only in it, keeping its hash and reporting it not created](../../packages/store/src/definitions.test.ts#L62))
- Putting a definition with new content makes a new version, which becomes the latest, and putting the content of the latest version again changes nothing and answers `created: false`.
- A new version of an agent definition makes no new version of a station that names it.
- `GET /stations/{id}` and `GET /agent-definitions/{id}` answer the latest version, and the routes under `versions` answer every version or the one a hash names.
- Putting again the content of an earlier version makes that version the latest again under the hash it had, makes no new version, and answers `created: true`.
- The hash that names a version leaves out a `description` and an `outcomeDescriptions` on the body itself and on an entry of a list directly under it, such as an item a station produces, so a put that rewords only those makes no new version and the floor answers the newest words, and a key of one of those names any deeper, such as an environment variable named `description`, is content like any other. ([validated by writes an event for cluster east when only its env variable named description changes](../../packages/store/src/clusters.test.ts#L76))
- Two definitions of one kind with the same content under different ids have the same hash, and a visit records only the hash.
- The versions of a definition are listed newest first by the time each was last put, archived versions included, and the list of latest definitions is ordered by id in code-point order.
- `GET /stations` and `GET /agent-definitions` leave out what is archived, and `?name=<id>` narrows the list to that one id.

## What a visit runs

- A visit of an agent station runs the latest version of the agent definition its station names, as that definition is when the visit opens.
- A version that is put after a visit opened changes nothing of what that visit recorded.
- A visit of an agent station whose agent definition does not exist is refused with `no agent definition "<id>"`, and that message is the reason of the run's `error`.
- The agent definition version a visit records names the version and not the variant laid over it, so visits of two repositories can record one version and run different settings.

## Repository variants

- An agent definition holds its variants in its body, one for each repository under `variants`, so a variant is set by putting the definition with `PUT /agent-definitions/{id}`, which makes a new version, and no route sets a variant alone.
- When a run has a repository and the agent definition has a variant for it, the visit runs the variant laid over the definition's settings by field, by key of `config` and by model of `prices`.
- A run with no repository picks no variant and runs the definition's own settings.
- A put stores the body it is given, so a put whose body holds no `variants` makes a latest version with none, and applying a collection keeps the variants the floor holds by putting them again with the new settings.
- The variant of an agent definition is found for a repository whatever case the definition spells the repository in.

## Tags

- The tags of an agent definition say which cluster agents may run its visits.

## Deleting

- `DELETE /stations/{id}` archives the station and keeps every version a visit references.
- `DELETE /agent-definitions/{id}` archives the agent definition, and answers 409 while the latest version of a station that is not archived references it.
- A visit that opens at a node that names an archived station by its id is refused with `no station "<id>"`, and its run settles as `error`, while a node that pins a version of that station still opens.
- Putting a station or an agent definition that was archived brings it back: the version that was put is the latest, and its other versions stay archived.
- A `DELETE` of a station or an agent definition answers 204, also for an id the floor does not know and for one that is archived already, and the delete of a station is never refused.
