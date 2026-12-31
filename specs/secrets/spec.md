# Secrets

An agent's own secrets are keys of one Kubernetes Secret that the floor keeps for each repository, and a person sets and removes those keys through the floor without reaching a cluster. This spec says which secret a visit receives and what happens when it is missing, how a key is set, removed and listed, what the floor never answers or stores, and how a cluster agent takes and settles a change. The website's page [agent file](../../website/src/content/docs/specs/agent-file.md) says how an agent names a secret and how a repository's secrets are set, the [API sketch](../../docs/api_sketch.md) lists the routes under "Repository secrets", and [decisions](../../docs/decisions.md) says why a value is sealed. What a definition's `secrets` entry may hold is in [definitions](../definitions/spec.md), what each kind of caller reaches and what a visit token and a gateway token are is in [security](../security/spec.md), and what the brief of a visit holds is in [agent-pods](../agent-pods/spec.md).

## What a visit receives

- A secret that an agent definition names reaches the agent as an environment variable of its container, valued from a key of the Kubernetes Secret kept for the repository of the run, which the pod reads when it starts.
- The floor names that Secret from the repository of the run alone and puts the name in the brief of the visit, so a visit never receives a key of another repository's Secret or of `agent-secrets`.
- For a visit of a run with no repository whose agent definition names secrets, the floor gives no brief and no pod starts.
- The floor does not check that a key exists before a run, and when the Secret or the key is missing the pod cannot start and the visit fails.
- On a cluster whose subsystem names a version older than v0.23.0 or none, the cluster agent refuses a visit that names secrets and starts no pod for it.

## Setting and removing a key

- `PUT /repository-secrets/keys/{key}` sets a key of a repository's Secret and `DELETE /repository-secrets/keys/{key}` removes one, and each answers 202 with the name of the Secret, the change it queued for each cluster and the clusters it skipped.
- `PUT /repository-secrets/keys/{key}`, `DELETE /repository-secrets/keys/{key}` and `GET /repository-secrets` take the service token alone.
- A cluster is ready when it is live and has reported a sealing key, a set is queued for every ready cluster, and the answer names every other cluster as `skipped`.
- With no cluster ready, `PUT /repository-secrets/keys/{key}` answers 409 and queues nothing.
- A set replaces every earlier unsettled set of that key on every cluster, and every skipped cluster is told to remove the key, so the old value does not outlive the new one.
- A delete is queued for every cluster the floor has on record, live or not, and it waits for a cluster that is away.
- A key takes letters, digits, `-`, `_` and `.`, up to 253 characters, and a value is 1 byte to 64 KiB.

## Sealing

- The floor answers the names of keys and never a value, on any route.
- The floor stores no value it can read: it seals the value for each ready cluster with the sealing key that cluster's agent reported, and it stores only what it sealed.
- A cluster agent makes its sealing key anew at every start and keeps the private half in its memory alone, so the change of a value sealed before the agent restarted settles as failed, with a reason that says to set the secret again.
- `PUT /clusters/{id}/repository-secrets` takes the sealing key of a cluster agent and answers 204, and it refuses a sealing key that no value can be sealed for.

## Changes

- `GET /clusters/{id}/repository-secret-changes` answers a cluster agent the unsettled changes of its cluster, oldest first.
- A set that is queued after a delete does not replace the delete, and the delete is handed out first.
- `POST /clusters/{id}/repository-secret-changes/{changeId}/settled` settles a change, as failed when its body carries an error and as made otherwise, and answers 204, and a settled change is not handed out again.
- A change that settles as made is forgotten and its key is recorded for the cluster, or no longer recorded when the change removed the key.
- A change that settles as failed stays in `failed` on its cluster, with its reason, until the next change of that key.
- A Secret of the repository's name that the floor did not make is never written: the cluster refuses the write, and the change settles as failed and says so.
- The three routes under `/clusters/{id}` take the service token and also the own token of a cluster, for its own id.

## Listing

- `GET /repository-secrets` answers the name of the repository's Secret and, for each cluster, whether it is ready, the keys the floor has set there, the changes still on their way and the changes that failed.
- The keys that the floor answers are its own record of what it set and each cluster settled as made, so a key that is changed in the cluster by hand is not seen, and the floor refuses a report in which a cluster agent tells what a Secret holds.
- Removing a cluster forgets its sealing key, its keys and its changes.
- Revoking the token of a cluster drops its sealing key and every value sealed for it and shows those sets as failed, so nothing is sealed for the cluster until its agent reports a sealing key again.
