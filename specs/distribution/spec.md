# Distribution

A floor serves several clusters, and each cluster runs a cluster agent that pulls what it needs from the floor. This spec says how a cluster is created and removed, what a cluster token is and what it reaches, what pausing a cluster does, what a recipe is, and how a new version of an agent definition reaches the clusters. The page [HTTP API](../../website/src/content/docs/reference/http-api.md) lists the routes, the page [Install on a cluster](../../website/src/content/docs/reference/install.md) says how a cluster joins, and the design page [assembly_run_storage](../../docs/assembly_run_storage.md) holds the details, under "Distribution and presence". When a cluster is live and what registering sets are in [presence](../presence/spec.md), what the other kinds of caller are answered is in [security](../security/spec.md), how a dispatch is claimed is in [dispatch](../dispatch/spec.md), and how an agent definition is versioned is in [definitions](../definitions/spec.md).

## Clusters

- `POST /clusters` creates a cluster with its id and its tags, and answers the cluster's own token once.
- `GET /clusters` lists every cluster, the offline and the never seen ones too, and says of each whether it is live, whether it is paused and whether it has a token of its own.
- `DELETE /clusters/{id}` removes a cluster with what it holds, and its tokens stop working.
- `POST /clusters`, `GET /clusters`, `PUT /clusters/{id}/paused`, `POST /clusters/{id}/token` and `DELETE /clusters/{id}` answer the service token alone.

## Registering

- `PUT /clusters/{id}` registers a cluster with its tags, its build, its subsystem and its model catalog.
- A cluster token registers only the id of its own cluster, and only within the tags of that cluster.
- A cluster that has no token of its own registers with the service token.

## Cluster tokens

- A cluster token is the token of one cluster, and it reaches only the routes the cluster agent calls.
- `PUT /clusters/{id}/repository-secrets`, `GET /clusters/{id}/repository-secret-changes` and `POST /clusters/{id}/repository-secret-changes/{changeId}/settled` take a cluster's own token for its own id, beside the service token.
- `POST /clusters/{id}/token` mints a new token for the cluster and answers it once.
- The token that a new one replaces keeps working until the new token is first used.
- `POST /clusters/{id}/token` with `revokePrevious: true` stops the old token at once.
- A cluster on the service token gets its first token of its own from `POST /clusters/{id}/token`, and that token is limited to the tags the cluster holds.
- `POST /clusters/{id}/token` answers 404 for an id the floor does not know.

## Pausing

- `PUT /clusters/{id}/paused` with `paused: true` takes a cluster out of rotation, and with `paused: false` it puts the cluster back.
- A paused cluster still registers.
- The claims of a paused cluster answer nothing.

## Recipes

- A cluster agent makes one recipe for each settings a visit runs, and the visits that run the same settings share it.
- A recipe is named after the version merged with the variant of the visit's repository and not after the version alone, so two repositories can run two recipes of one version.
- A recipe is removed by a sweep and never by the abort of a visit, and the sweep spares a recipe younger than ten minutes.
- `GET /agent-definitions/{id}/recipes` answers the settings a visit of the definition's latest version gets.

## Distributing agent definitions

- A put that makes a new latest version of an agent definition writes one `agent_definition.changed` event for each registered cluster, tagged `cluster:<id>`.
- A cluster that registers later gets one such event for every agent definition whose latest version it does not hold.
- The cluster agent claims the events of its own cluster like a dispatch, and it applies the latest version when it handles one, never the version the event named, so a late or a repeated event sets no cluster back.
- The cluster agent acks the event only once its cluster reads that version back, and anything else fails the event, which the queue tries again.
- The local agents register as a cluster of their own, which the floor routes to by `cluster:<id>` like any other cluster, and which holds no recipes.
- `GET /agent-definitions/presence` answers `all` for an agent definition when every live cluster holds its latest version, `some` when a cluster holds a version but not every one the latest, and `none` when none holds any.
- `GET /agent-definitions/{id}/clusters` answers the clusters that hold the agent definition.
