---
title: HTTP API
description: The routes the floor serves, who may call each, and how a reader starts and reads an assembly run.
wordBudget: 400
sidebar:
  order: 3
---

Every route below is on the api, at `$FLOOR_API_URL`. Bodies are JSON in `camelCase`, and the YAML files are `snake_case`. Lists take `limit` up to 200 and a `cursor` to hand back unchanged, and some need a filter.

## Authentication

Send `authorization: Bearer <token>` with every call but the health routes, the key set, and `/skills/settings.json`. There are three tokens.

| Token | Who holds it | What it reaches |
| --- | --- | --- |
| A cluster token | The cluster agent of one cluster, from `POST /clusters` | The ten routes marked "cluster" below, and only for its own cluster: `PUT /clusters/{id}`, `GET /station-runs/{id}/brief`, `GET /agent-definitions/{id}/recipes`, `POST /events`, `POST /events/claim`, `POST /events/{id}/ack`, `POST /events/{id}/fail`, `PUT /clusters/{id}/repository-secrets`, `GET /clusters/{id}/repository-secret-changes` and `POST /clusters/{id}/repository-secret-changes/{changeId}/settled` |
| The service token | You, a worker, the cluster agent, the CLI | Every route |
| A visit token | The agent pod of one visit, or the service station working it | Only the eleven routes marked "visit" below, and only for its own visit. Each read of the brief mints a fresh one. It expires at the visit's deadline, the agent's `timeout_minutes` later when its definition names a model fallback, or 60 minutes after the brief for a visit that has none |

On a route that asks for a token, a missing, wrong or expired one is `401`. A visit token or a cluster token on a route it does not reach, or for another visit or another cluster, is `403`. A route marked "anyone" asks for no token and answers every caller the same. A live socket takes the upgrade and then closes with code `4401` for anything but the service token. `GET /blobs/{hash}` answers a visit token `404` for a file it does not cover. A [gateway token](#gateway-tokens) is for another service, so it is `401` on a route that asks for a token and `4401` on a socket.

## Errors

An error is `application/problem+json`. `errors` lists every problem of a refused request.

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "invalid start request",
  "errors": ["startItems.launch_id: required by the line, as kind \"value\""]
}
```

## Definitions

Assembly lines, stations and agent definitions share one set of routes. Replace `{kind}` with `assembly-lines`, `stations` or `agent-definitions`.

| Route | What it does | Who |
| --- | --- | --- |
| `GET /{kind}`, `GET /{kind}/{id}` | Lists the latest versions, or one | service |
| `GET /{kind}/{id}/versions`, `GET /{kind}/{id}/versions/{hash}` | Lists the versions, or one | service |
| `POST /{kind}` | Creates a definition | service |
| `PUT /{kind}/{id}` | Puts a version. The same content twice changes nothing | service |
| `DELETE /{kind}/{id}` | Archives it and answers `204`. `409` for an assembly line while a run on it is open, a run on a repository's own version included, and for an agent definition while the latest version of a station that is not archived names it. A station is always archived | service |
| `GET /assembly-lines/{id}/repos/{repo}`, `GET /assembly-lines/{id}/repos/{repo}/versions` | Reads one repository's own version of a line, or its versions. `{repo}` is the repository's name as one URL-encoded segment, such as `github.com%2Facme%2Fwidgets`, and its case does not matter | service |
| `PUT /assembly-lines/{id}/repos/{repo}` | Puts that repository's version of the line. `409` when the line has no floor-wide version that is not archived. A start for the repository then runs this version, and a start for any other repository runs the floor-wide one; what starts the line is read from the floor-wide line alone | service |
| `DELETE /assembly-lines/{id}/repos/{repo}` | Archives the repository's version, so the next start runs the floor-wide one. `409` while that repository has an open run on it | service |
| `GET /migrations`, `GET /migrations/{name}`, `PUT /migrations/{name}` | Reads and records the files `floor-pipeline migrate` ran | service |

## Runs

| Route | What it does | Who |
| --- | --- | --- |
| `POST /assembly-lines/{id}/start` | Starts a run, or joins the open run on the same subject. With the token of an open visit of a service station, the run is remembered as started the way that visit's run was. `403` for an agent's visit, `409` for a visit that has reported | service, visit |
| `GET /assembly-runs` | Lists runs. A filter is required: `line`, `open`, `repo`, `withoutRepo`, `subject` or `since` | service |
| `GET /assembly-runs/{id}` | The run, its bag, its current node and its cost | service |
| `POST /assembly-runs/{id}/cancel` | Settles the run as cancelled, drops its queued events that no worker has claimed, and sends `station_run.abort` for each open visit. It writes no report, so an open visit of an agent or a service stays open until its deadline, when it has `failed` with `timeout`, and a human visit stays open. The run stays cancelled | service |
| `GET /assembly-runs/{id}/live` | A WebSocket that replays and follows one run. It closes with code `4401` for anything but the service token | service |
| `GET /assembly-runs/live` | A WebSocket that says which run started and which run changed, by id, and nothing of what happened in it. It closes with code `4401` for anything but the service token | service |
| `GET /costs` | Cost by `group`, with a filter | service |

Start a run with one item per argument of the line.

```bash
curl -s -X POST -H "authorization: Bearer $FLOOR_SERVICE_TOKEN" \
  -H 'content-type: application/json' \
  $FLOOR_API_URL/assembly-lines/launch-approval/start \
  -d '{"startItems":{"launch_id":{"kind":"value","ref":"checkout-api","by":"start"}}}'
```

It answers `201`, or `200` with `"joined": true` when a run on that subject was open.

```json
{
  "run": {
    "id": "7f79b2c3-e0d7-42ba-a412-8db10407cf2f",
    "lineId": "launch-approval",
    "subjectKey": "launch_id:checkout-api",
    "startItems": { "launch_id": { "by": "start", "ref": "checkout-api", "kind": "value" } },
    "outcome": null,
    "finishedAt": null
  },
  "joined": false
}
```

`GET /assembly-runs/{id}` answers while the run waits at its first node.

```json
{
  "run": { "id": "7f79b2c3-e0d7-42ba-a412-8db10407cf2f", "outcome": null, "finishedAt": null },
  "bag": { "launch_id": { "by": "start", "ref": "checkout-api", "kind": "value" } },
  "currentNode": "product-review",
  "cost": null
}
```

## Visits

| Route | What it does | Who |
| --- | --- | --- |
| `GET /station-runs?run={id}` | Lists the visits of a run | service |
| `GET /station-runs/{id}` | One visit, with its outcome, deadline and cost | service |
| `GET /station-runs/{id}/brief` | What the visit needs, its settings, a fresh visit token and its gateway tokens. A cluster token reads it only while its cluster holds the claim on the visit's dispatch | service, visit, cluster |
| `POST /station-runs/{id}/records`, `GET /station-runs/{id}/records` | Writes and reads its logs, turns and model calls | service, visit |
| `POST /station-runs/{id}/sink` | Takes the events of an agent's supervisor | service, visit |
| `POST /station-runs/{id}/git-credential` | A git credential for a repository the visit needs. `409` once the visit has reported or its run has ended, `501` when none is configured | service, visit |
| `GET /conversations/{id}`, `POST /conversations/{id}` | Reads and saves a visit's conversation | service, visit |
| `GET /skills/settings.json` | The agent's settings, which a pod's init fetches with no credential. It answers `{}` | anyone |

## Events

| Route | What it does | Who |
| --- | --- | --- |
| `POST /events` | Posts an event. A repeated `dedupeKey` answers `201` with the first event. `400` for a key that begins with `schedule:`, `station_run.` or `internal.`, which are the floor's own, except a visit's own `station_run.reported:<visit id>` on its report. A visit token may post only `station_run.reported` for its own visit, and a cluster token only `agent_definition.reported` for its own cluster. `403` for a `schedule.<name>.tick`, which only the schedule posts, and for an `internal.*` event, which only the floor posts. A `station_run.reported` is checked at once and queues nothing when refused: `404` with `no visit "<id>"` for a visit the floor does not have, `400` with `station_run.reported: <reason>` for a payload that is not a report (a `visitId` that is not a UUID included), `400` with `visit "<id>" is in run "<run>", not "<runId>"` when the event's `runId` is another run's, and `400` with the reason when the node is not in the line (`node <id> is not in the line`), is a marker (`node <id> names no station, so it takes no report`), or when the outcome or a produced name is not one the station declares, and `400` with `<name> cannot be <value>: station <id> allows <a>, <b>` for a value outside the item's `enum`. A missing need is not checked here, because it depends on the run's bag, so it is refused when the next node opens. A queued report takes its run from its visit | service, visit, cluster |
| `GET /events`, `GET /events/{id}` | The feed, which needs `since`, `name`, `run` or `station-run`, and one event | service |
| `POST /events/claim` | A worker claims dispatches, aborts and changed agent definitions for the `tags` it offers. A cluster token claims only within the tags of its own cluster. `204` with no body when nothing is claimed. A paused cluster is given aborts and changed agent definitions, and no dispatch | service, cluster |
| `GET /workers` | The last claim each tag saw: `tag`, `claimedBy` and `lastClaimAt` | service |
| `POST /events/{id}/ack`, `POST /events/{id}/fail` | Settles a claimed event, or requeues it. A cluster token settles only an event its own cluster claimed. A call on an event already acked, dead or dropped, or a service token's call naming a former holder, answers `204` and changes nothing | service, cluster |
| `POST /events/{id}/renew` | A claim lasts five minutes unless renewed. This renews the claim of the worker in `x-worker-id`: `204`, `409` if it does not hold it, `400` without the header. The header is optional on claim, ack and fail, and `400` when empty. Cluster agents and older station SDKs do not renew | service |

A report from station `reviewer`, whose `review_mode` has `enum: [links_only, whole_diff]`, that gives `"review_mode": "full"` is refused, and nothing is queued:

```json
{
  "type": "about:blank",
  "title": "Bad Request",
  "status": 400,
  "detail": "review_mode cannot be full: station reviewer allows links_only, whole_diff"
}
```

## Blobs

| Route | What it does | Who |
| --- | --- | --- |
| `POST /blobs` | Stores the body's bytes, 64 MiB at most, and answers `201` with `{hash, size}`, where `hash` is `sha256-<hex>`. The same bytes again answer the same. An upload with a visit token belongs to that visit: it reads the blob at once, and the blob is kept while the visit is open. Any other upload is deleted after a day unless a start, a report or an assembly line names it. `413` above the cap | service, visit |
| `GET /blobs/{hash}` | Reads them. A visit token reads only the files its visit was given or uploaded, and any other hash is `404` | service, visit |

## Schedules

| Route | What it does | Who |
| --- | --- | --- |
| `GET /schedules`, `GET /schedules/{id}` | Lists schedules, or one | service |
| `POST /schedules`, `PUT /schedules/{id}`, `DELETE /schedules/{id}` | Creates, changes and removes one | service |
| `POST /schedules/{id}/trigger` | Ticks it now | service |

## Clusters

| Route | What it does | Who |
| --- | --- | --- |
| `POST /clusters` | Creates a cluster with its `id` and `tags` and returns its own token once | service |
| `GET /clusters` | Every cluster, offline and never seen ones too: `tags`, `registeredAt`, `lastSeenAt` (null until it first registers), `live`, `paused`, `ownToken` (false while it uses the service token), build, subsystem and models | service |
| `PUT /clusters/{id}` | Registers a cluster with its `tags`, its build, its subsystem and its model catalog (`models`). The cluster agent calls it, and a cluster token may register only its own id, within the tags a service gave it | service, cluster |
| `PUT /clusters/{id}/paused` | `{paused: true}` takes a cluster out of rotation, `{paused: false}` puts it back. A paused cluster still registers, and its claims answer no dispatch | service |
| `POST /clusters/{id}/token` | Mints a new token for the cluster and answers `{token}` once. The old token keeps working until the new one is first used, and `{revokePrevious: true}` stops it at once. A cluster on the service token gets its first token this way. `404` for an unknown id | service |
| `DELETE /clusters/{id}` | Removes a cluster with what it holds. Its tokens stop working | service |
| `GET /agent-definitions/presence` | Which clusters hold which agent definitions, and whether their model catalogs can run each one's model (`modelAvailable`) | service |
| `GET /agent-definitions/{id}/clusters` | The clusters that hold one | service |
| `GET /agent-definitions/{id}/recipes` | The settings a visit of its latest version gets | service, cluster |
| `GET /repository-secrets?repo={repo}` | The name of the repository's Secret and, for each cluster, the keys the floor has set there, the changes still pending and the ones that failed. Never a value | service |
| `PUT /repository-secrets/keys/{key}` | Sets a key of the repository's Secret from `{repo, value}`. `202` with `{secret, changes, skipped}`, where `skipped` names the clusters that could not take it. `409` when no live cluster has reported a sealing key | service |
| `DELETE /repository-secrets/keys/{key}?repo={repo}` | Removes a key on every cluster the floor has a record of. `202` with the same answer | service |
| `PUT /clusters/{id}/repository-secrets` | The cluster agent reports its `sealingKey`. `204` | service, cluster |
| `GET /clusters/{id}/repository-secret-changes` | The cluster's unsettled changes, oldest first | service, cluster |
| `POST /clusters/{id}/repository-secret-changes/{changeId}/settled` | The cluster agent settles a change as made, or as failed with `{error}`. `204`, or `404` for a change that is not unsettled on that cluster | service, cluster |

## Gateway tokens

An MCP server with a [`visit_token`](/floor/specs/agent-file/) gets a token the floor signs for each visit, in the brief's `serverTokens` under the server's name. It is a JWT signed with Ed25519 (`alg: EdDSA`), and its `kid` is the RFC 7638 thumbprint of the signing key.

| Claim | What it holds |
| --- | --- |
| `iss` | The floor's address, `FLOOR_BASE_URL` |
| `aud` | The audience the definition names |
| `sub`, `run` | The visit's id and its run's |
| `repo` | The run's repository, `host/owner/name` in lower case |
| `scope` | The definition's scopes, joined by single spaces |
| `iat`, `exp` | When it was signed and when it expires: at the visit's deadline, or up to `timeoutMinutes` later when the definition names a `modelFallback`. Seconds, never more than 24 hours apart |

| Route | What it does | Who |
| --- | --- | --- |
| `GET /.well-known/jwks.json` | The public keys a token verifies with, the signing key first, then the retired ones | anyone |

The cluster agent writes each token of the brief into `agent-secrets` as `Bearer <token>`, under the key `visit-<visit id>-gateway-token.<server name>`, and the pod sends it to the server as its `Authorization` header. It expires with the visit token, after 24 hours at most, and a visit that runs again gets a new one.

The brief is `422` when the floor has no signing key, the run names no such repository, or the deadline is more than 24 hours away. Such a visit fails with the floor's reason.

## Health

| Route | What it does | Who |
| --- | --- | --- |
| `GET /healthz`, `GET /readyz` | `/healthz` answers `200` while the process is up, and asks the database nothing. `/readyz` answers `200` while the database is reachable, and `503` with `database unreachable` otherwise | anyone |
| `GET /version` | The build, the schema version, whether this replica runs the loop, and what each live cluster runs, its model catalog included. A cluster is live when it registered within the last 5 minutes, and a paused cluster that is live is listed | anyone |
| `GET /metrics` | Prometheus metrics, listed in [Metrics](/floor/reference/metrics/) | anyone |
