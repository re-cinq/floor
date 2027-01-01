# Distribution

A floor serves several clusters, and each cluster runs a cluster agent that pulls what it needs from the floor. This spec says how a cluster is created and removed, what a cluster token is and what it reaches, what pausing a cluster does, what a recipe is, and how a new version of an agent definition reaches the clusters. The page [HTTP API](../../website/src/content/docs/reference/http-api.md) lists the routes, the page [Install on a cluster](../../website/src/content/docs/reference/install.md) says how a cluster joins, and the design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, under "Distribution and presence". When a cluster is live and what registering sets are in [presence](../presence/spec.md), what the other kinds of caller are answered is in [security](../security/spec.md), how a dispatch is claimed, and what a claim, an ack and a fail made with a cluster token are cut to, is in [dispatch](../dispatch/spec.md), what the cluster agent does with an Agent a day old is in [sweep](../sweep/spec.md), and how an agent definition is versioned is in [definitions](../definitions/spec.md).

## Clusters

- `POST /clusters` creates a cluster with its id and its tags, and answers the cluster's own token once.
- `GET /clusters` lists every cluster, the offline and the never seen ones too, and says of each whether it is live, whether it is paused and whether it has a token of its own.
- `DELETE /clusters/{id}` removes a cluster with what it holds and with its `agent_definition.changed` events that are not settled, and its tokens stop working.
- `POST /clusters`, `GET /clusters`, `PUT /clusters/{id}/paused`, `POST /clusters/{id}/token` and `DELETE /clusters/{id}` answer the service token alone.
- `POST /clusters` answers 409 for an id that exists and 400 for a body without tags or with no id or an empty one, and it creates nothing in either case.
- The floor keeps only the SHA-256 of a cluster token, so a token that was answered once cannot be read again.
- `GET /clusters` lists the clusters by id, and it answers for each its tags, the time it first registered, the time it was last seen, its build, its subsystem and its model catalog.
- `DELETE /clusters/{id}` and `PUT /clusters/{id}/paused` answer 404 for an id the floor does not know, and a pause body without a boolean `paused` is answered 400.

## Registering

- `PUT /clusters/{id}` registers a cluster with its tags, its build, its subsystem and its model catalog, which replace what the cluster had of each, and it leaves the pause, the tokens and the time of the first registration as they were.
- A cluster token registers only the id of its own cluster, and only within the tags its cluster was created with, the tags the service token registered for it and the tag `cluster:<id>`, and any other registration is answered 403 and writes nothing. ([validated by answers 403 to team:red after east narrowed to kind:agent, and keeps listing kind:agent](../../apps/api/src/routes/cluster-tag-bound.test.ts#L85), [validated by answers 204 to a service token registering team:red, and lists exactly what it registered](../../apps/api/src/routes/cluster-tag-bound.test.ts#L107), [validated by answers 204 to east registering $then once a service token registered team:red](../../apps/api/src/routes/cluster-tag-bound.test.ts#L120), [validated by refuses a cluster token registering another id or tags beyond its own, and accepts its own id and allowed tags](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L250), [validated by writes nothing when PUT /clusters/{id} refuses a cluster token another id or tags beyond its own](../../apps/api/src/routes/cluster-token-refusals.test.ts#L55))
- A cluster that has no token of its own registers with the service token, and a registration with the service token for an id the floor does not know creates that cluster with no token of its own.
- A cluster that registers with fewer tags claims only within those, and it can register with all of its tags again. ([validated by answers 204 to east registering $first and then both tags it was created with](../../apps/api/src/routes/cluster-tag-bound.test.ts#L50), [validated by claims only the kind:agent dispatch after east registered kind:agent alone](../../apps/api/src/routes/cluster-tag-bound.test.ts#L66), [validated by claims the team:blue dispatch once east has registered kind:agent alone and then both tags](../../apps/api/src/routes/cluster-tag-bound.test.ts#L58))

## Cluster tokens

- A cluster token is the token of one cluster, and it reaches only the ten routes the cluster agent calls: `PUT /clusters/{id}`, `GET /station-runs/{id}/brief`, `GET /agent-definitions/{id}/recipes`, the three repository secret routes, `POST /events`, `POST /events/claim`, `POST /events/{id}/ack` and `POST /events/{id}/fail`. ([validated by refuses a cluster token on starting or cancelling a run, putting an agent definition, creating a cluster, foreign posts, and every route outside the cluster scope](../../apps/api/src/routes/cluster-tokens.acceptance.test.ts#L222))
- `POST /clusters/{id}/token` mints a new token for the cluster and answers it once, and it takes no body or a body with `revokePrevious` alone.
- The token that is in use when a new one is minted keeps working until the new token is first used, and when a second token is minted before the first new one was used, that first new token stops working at once and the token in use keeps working.
- `POST /clusters/{id}/token` with `revokePrevious: true` stops the old token at once.
- A cluster on the service token gets its first token of its own from `POST /clusters/{id}/token`, and that token is limited to the tags the cluster holds.
- `POST /clusters/{id}/token` answers 404 for an id the floor does not know.
- A cluster token posts only `agent_definition.reported` to `POST /events`, and only with its own cluster id in the payload, and any other post is answered 403.
- `GET /agent-definitions/{id}/recipes` answers any cluster token for any agent definition, whatever the tags of its cluster.
- A cluster agent on its own token dispatches a visit it claimed: it reads the brief of the visit and launches its pod.
- `GET /station-runs/{id}/brief` answers a cluster token only while its cluster holds the claim on the dispatch of that visit, and any other ask with a cluster token is answered 403, also for a visit the floor does not have. ([validated by returns 200 with the service token's brief for the dispatch east holds](../../apps/api/src/routes/brief-cluster.acceptance.test.ts#L95), [validated by returns 403 for the claim, not the scope, when $holding](../../apps/api/src/routes/brief-cluster.acceptance.test.ts#L84))

## Pausing

- `PUT /clusters/{id}/paused` with `paused: true` takes a cluster out of rotation, and with `paused: false` it puts the cluster back.
- A paused cluster still registers.
- The claim of a paused cluster is given no dispatch and is still given aborts and changed agent definitions, it is answered 204 with no body when it claims nothing, and what the cluster claimed before stays claimed. ([validated by returns the abort and leaves the new dispatch queued until resumed, naming it by $naming](../../apps/api/src/routes/clusters-paused-abort.acceptance.test.ts#L39), [validated by returns agent_definition.changed, then 204 with a dispatch still queued, recording no worker claim](../../apps/api/src/routes/clusters-paused-abort.acceptance.test.ts#L60))
- A claim made with the service token says which cluster it is for in the `x-floor-cluster` header and answers no dispatch when a cluster named there is paused, and a service-token claim that names no cluster is never held back by a pause. ([validated by gives the waiting dispatch to a claim on the service token that names no cluster](../../apps/api/src/routes/clusters-paused-abort.acceptance.test.ts#L83), [validated by returns the abort and leaves the new dispatch queued until resumed, naming it by $naming](../../apps/api/src/routes/clusters-paused-abort.acceptance.test.ts#L39))
- A pod whose run was cancelled is stopped, also while its cluster is paused.

## Recipes

- A cluster agent makes one recipe for each settings a visit runs, and the visits that run the same settings share it, except that a visit whose agent definition names an MCP server that asks for a gateway token gets a recipe of its own.
- A recipe is one Station and one AgentDefinition of the same name, which is `floor-` and the first 12 hex characters of the SHA-256 of their content, and that content holds the version merged with the variant of the visit's repository, so two repositories can run two recipes of one version.
- A recipe is removed by a sweep and never by the abort of a visit, and the sweep removes a recipe the floor made that is ten minutes old or more and that no Agent names, and it keeps the recipe of each agent definition and variant that was pushed last though no Agent runs it. ([validated by keeps only version 1's recipe when swept 11 minutes after version 1, 2, then 1 again](../../apps/cluster-agent/src/kube/kube-recipe-holder.test.ts#L63))
- `GET /agent-definitions/{id}/recipes` answers the id, the hash and the body of the definition's latest version, the floor's base URL, and one recipe for the base settings and one for each repository variant, each with the settings a visit gets and its model secret key, and it answers 404 for an id the floor does not know.
- A recipe that already exists under the name is taken as the one the visit runs, and it is not compared or rewritten.
- A cluster agent sweeps when it starts and every ten minutes after, after the dispatches of the tick and never beside one, and the sweep touches only what carries the floor's recipe label or is named `floor-<uuid>`.
- A recipe that the cluster agent pushes for an `agent_definition.changed` event carries the agent definition's id as a label and the version, the variant, the whole body and the time of the push as annotations, and a recipe that is there already is marked in place.
- A recipe that was pushed before any visit names, for an MCP server that asks for a gateway token, a Secret key that nothing writes, so a pod started from it by hand does not start.

## Distributing agent definitions

- A put that makes a new latest version of an agent definition writes one `agent_definition.changed` event for each cluster on record, tagged `cluster:<id>`, also for a cluster that was never seen, is offline or is paused.
- A cluster that registers gets one such event for every agent definition whose latest version it does not hold, unless an event of that agent definition already waits for it, and it gets none for an archived agent definition.
- The cluster agent claims the events of its own cluster like a dispatch, and it applies the latest version when it handles one, never the version the event named, so a late or a repeated event sets no cluster back.
- The cluster agent acks the event once its cluster reads that version back, it also acks, with nothing applied, when the floor no longer has the agent definition, and anything else fails the event, which the queue tries again.
- The local agents register as a cluster of their own, which the floor routes to by `cluster:<id>` like any other cluster, and which holds no recipes.
- `GET /agent-definitions/presence` answers `all` for an agent definition when every live cluster holds its latest version, `some` when a live cluster holds a version but not every one the latest, and `none` when no live cluster holds any or no cluster is live, and it counts a paused cluster and a cluster whose tags do not cover the agent definition like any other.
- `GET /agent-definitions/{id}/clusters` answers the clusters that hold the agent definition, and for each the hash and the body the cluster read back and when it applied it.
- A cluster that holds no recipes fails every `agent_definition.changed` event with `this cluster holds no recipes`.
- `GET /agent-definitions/presence` also answers, for each agent definition, the hash of its latest version, each live cluster with the hash it holds and whether that is the latest, and `modelAvailable`, which is true, false or `unverified` as the catalogs of the live clusters that could take its visits say.

## Reported holdings

- A cluster agent reports what its cluster holds of an agent definition as the event `agent_definition.reported`, with `clusterId`, `definitionId` and `body`, after every push and within seconds of a person editing a pushed recipe in Kubernetes, and the floor records it as what that cluster holds.
- When the reported body is an older version the floor holds, the floor records that the cluster holds that version and makes no new version.
- When the reported body is no version the floor holds and passes the check that `POST /agent-definitions` makes, the floor stores it as the newest version of that agent definition, created by `cluster:<id>`, makes the agent definition when it has none under that id, and writes `agent_definition.changed` for every cluster on record.
- When the reported body fails that check, the floor records it as what that cluster holds and makes no version of it, and the cluster gets the latest version again when it next registers. ([validated by keeps the put version of reviewer latest and holds east's body with $problem](../../apps/api/src/routes/clusters.test.ts#L148), [validated by queues the put version to east when it registers again after reporting a body without a prompt](../../packages/store/src/clusters-refused-holding.test.ts#L31))
- An `agent_definition.reported` whose payload lacks `clusterId`, `definitionId` or an object `body` is dead-lettered.
- A cluster cannot change an agent definition for other clusters with a body the floor did not check: a version that other clusters are sent has passed the checks that `POST /agent-definitions` makes.
