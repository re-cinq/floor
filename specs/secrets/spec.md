# Secrets

An agent's own secrets are keys of one Kubernetes Secret that the floor keeps for each repository, and a person sets and removes those keys through the floor without reaching a cluster. This spec says which secret a visit receives and what happens when it is missing, how a key is set, removed and listed, what the floor never answers or stores, and how a cluster agent takes and settles a change. The website's page [agent file](../../website/src/content/docs/specs/agent-file.md) says how an agent names a secret and how a repository's secrets are set, the [API sketch](../../docs/api_sketch.md) lists the routes under "Repository secrets", and [decisions](../../docs/decisions.md) says why a value is sealed. What a definition's `secrets` entry may hold is in [definitions](../definitions/spec.md), what each kind of caller reaches and what a visit token and a gateway token are is in [security](../security/spec.md), and what the brief of a visit holds is in [agent-pods](../agent-pods/spec.md).

## What a visit receives

- A secret that an agent definition names reaches the agent as an environment variable of its container, valued from a key of the Kubernetes Secret kept for the repository of the run, which the pod reads when it starts.
- The floor names that Secret from the repository of the run alone and puts the name in the brief of the visit, so a visit never receives a key of another repository's Secret or of `agent-secrets`.
- For a visit of a run with no repository whose agent definition names secrets, the floor gives no brief and no pod starts.
- The floor does not check that a key exists before a run, and when the Secret or the key is missing the pod cannot start and the visit fails.
- On a cluster whose subsystem names a version older than v0.23.0, none, or one that is not written as `MAJOR.MINOR.PATCH` with an optional `v`, the cluster agent refuses a visit that names secrets and starts no pod for it.
- A visit that names secrets on such a cluster fails, and it does not wait for its deadline to fail.
- The Secret of a repository is named `agent-secrets-<owner>-<name>-<hash>`, with the owner and the name in lower case and every run of other characters a `-`, cut to fit 63 characters, where the hash is 16 hex characters of the SHA-256 of the whole repository name in lower case.
- The secrets a definition names are put on the Agent of the visit and never on its recipe, so the visits of two repositories share one recipe, and a cluster whose Agent resource has no field for them refuses the Agent, so nothing is read from `agent-secrets` in their place.

## Setting and removing a key

- `PUT /repository-secrets/keys/{key}` sets a key of a repository's Secret and `DELETE /repository-secrets/keys/{key}` removes one, and each answers 202 with the name of the Secret, the change it queued for each cluster and the clusters it skipped.
- `PUT /repository-secrets/keys/{key}`, `DELETE /repository-secrets/keys/{key}` and `GET /repository-secrets` take the service token alone.
- A cluster is ready when it is live and has reported a sealing key, a set is queued for every ready cluster, and the answer names as `skipped` every other cluster on record that has a sealing key on record, holds a key of this Secret or has a change of it on record.
- With no cluster ready, `PUT /repository-secrets/keys/{key}` answers 409 and queues nothing.
- A set replaces every earlier unsettled set of that key on every cluster, and every skipped cluster is told to remove the key, so the old value does not outlive the new one.
- A delete is queued for every cluster on record that has a sealing key on record, holds a key of this Secret or has a change of it on record, live or not, and it waits for a cluster that is away until that cluster's agent settles it.
- A key takes letters, digits, `-`, `_` and `.`, up to 253 characters, a value is 1 byte to 64 KiB, and a key or a value outside those bounds is answered 400.
- A new delete of a key replaces an earlier unsettled delete of that key on the same cluster, and it removes every unsettled set of that key on every cluster.
- A set that no cluster agent took within a day settles as failed with the reason `no cluster agent took this change within a day: set the secret again`, and a delete never expires.
- A set expires only when some change is queued or some cluster agent asks for its changes, so `GET /repository-secrets` can show a set older than a day as still on its way.
- `GET /repository-secrets` and `DELETE /repository-secrets/keys/{key}` answer 400 without `?repo=`, and `PUT /repository-secrets/keys/{key}` answers 400 for a body that lacks `repo` or `value` or holds any other key.
- The secret routes take the name of the repository as it is given and only fold its case, so a name without a host names a Secret of its own.

## Sealing

- The floor answers the names of keys and never a value, on any route.
- The floor stores no value it can read: it seals the value for each ready cluster with the sealing key that cluster's agent reported, and it stores only what it sealed.
- A cluster agent makes its sealing key anew at every start and keeps the private half in its memory alone, so the change of a value sealed before the agent restarted settles as failed, with a reason that says to set the secret again.
- `PUT /clusters/{id}/repository-secrets` takes the sealing key of a cluster agent, which replaces the one that cluster reported before, and answers 204, and it answers 400 for a sealing key that no value can be sealed for.
- A value is sealed for one cluster, one Secret and one key, and the cluster agent refuses a sealed value that was moved to another of them.
- A cluster agent reports its sealing key when it starts and every minute after and asks for its changes every five seconds, and it does both only when it is configured to keep repository secrets, so without that its cluster is never ready.

## Changes

- `GET /clusters/{id}/repository-secret-changes` answers a cluster agent the unsettled changes of its cluster, oldest first.
- A set that is queued after a delete does not replace the delete, and the delete is handed out first.
- `POST /clusters/{id}/repository-secret-changes/{changeId}/settled` settles a change, as failed when its body carries an error and as made otherwise, and answers 204, and a settled change is not handed out again.
- A change that settles as made is forgotten and its key is recorded for the cluster, or no longer recorded when the change removed the key.
- A change that settles as failed stays in `failed` on its cluster, with its reason and without its sealed value, until the next change of that key on any cluster, and a set that waited a day or whose cluster's token was revoked is in `failed` too.
- A Secret of the repository's name that the floor did not make is not written where the admission policy of the chart is installed: the cluster refuses the write, and the change settles as failed and says so.
- The three routes under `/clusters/{id}` take the service token and also the own token of a cluster, for its own id.
- The cluster agent settles every change it takes after one try, so a change the cluster refused for a passing reason settles as failed too and is not tried again.
- Settling a change that is not an unsettled change of that cluster, which is another cluster's change, a change already settled or replaced, or an id that is not a number, is answered 404, and a settlement body with a key other than `error` is answered 400.
- A delete that settles as failed is not handed out again, and the key stays in the floor's record for that cluster until someone deletes it again.
- A delete of a key of a Secret that is not there settles as made, and removing the last key leaves an empty Secret in place.
- The cluster agent itself checks only that the name of the Secret starts with `agent-secrets-`, so on a cluster without the admission policy a change is written into a Secret of that name that someone else made.

## Listing

- `GET /repository-secrets` answers the name of the repository's Secret and, for each cluster on record that has a sealing key on record, holds a key of this Secret or has a change of it on record, whether it is live, whether it is ready, when it last reported its sealing key, the keys the floor has set there, the changes still on their way and the changes that failed.
- The keys that the floor answers are its own record of what it set and each cluster settled as made, so a key that is changed in the cluster by hand is not seen, and the floor refuses a report in which a cluster agent tells what a Secret holds.
- Removing a cluster forgets its sealing key, its keys and its changes.
- Revoking the token of a cluster drops its sealing key and every value sealed for it and shows those sets as failed, and it leaves the keys recorded for the cluster and its queued deletes in place, so nothing is sealed for the cluster until its agent reports a sealing key again.
- A floor with no database keeps sealing keys, keys and changes in its memory alone, so they are gone after a restart.
