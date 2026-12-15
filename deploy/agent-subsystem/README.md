# The ai-agent-subsystem, vendored

This is what runs an agent station's visit: the controller that turns an `Agent` resource into a pod, and the five CRDs it reads: `Agent`, `AgentDefinition`, `AgentSpawner`, `ModelCatalog` and `Station`. It is vendored from [re-cinq/ai-agent-subsystem](https://github.com/re-cinq/ai-agent-subsystem) `deploy/` at v0.23.0, the release `@re-cinq/agent-contracts` in `apps/cluster-agent` is pinned to. The two move together.

This copy is for minikube (`npm run minikube-setup`) and for a cluster that runs nothing else, through the chart's `subsystem.*` values. re:cinq's internal cluster does not install it from here. There the operator is deployed from the upstream repository by Argo CD into its own namespace, `ai-agents`, and floor only names that namespace with `clusterAgent.agentsNamespace: ai-agents` (see [the chart's README](../chart/README.md#the-ai-agents-namespace)).

| file | from upstream | changed |
|---|---|---|
| `crds/*.yaml` | `deploy/crds/` | nothing |
| `controller.yaml` | `deploy/controller.yaml`, `deploy/rbac/controller-rbac.yaml` (including the AgentSpawner and ModelCatalog rules) | namespace and images are placeholders; one replica; 1Gi memory limit; the pull secret is named |

Two upstream pieces are left out on purpose. The `NetworkPolicy` is one, because on minikube the floor is a host process, which is exactly the traffic it would drop. The `agent-launcher` service account is the other, because the cluster agent runs on the host under your own kubeconfig.

The images are not taken from upstream's `deploy/`. A tag's `deploy/` pins the digests of the release before it (at v0.11.6 it still pinned v0.11.3), so the digests are read from the registry for the tag itself. The digests in `scripts/setup-minikube-agents.sh` are the ones the v0.23.0 release published, checked by their image label.

Since v0.21.0 Claude Code and Codex runs can call Microsoft Foundry through entries in `agent-secrets`, and the git credential helper asks the broker for a repository on any https git host, not only github.com. v0.21.1 also offers the pod's repository token as `GH_ENTERPRISE_TOKEN`, so `gh` is authenticated on a self-hosted GitHub Enterprise Server. v0.21.3 creates an empty `~/.claude/settings.json` when a run has none, so a Claude run no longer fails with `Settings file not found: /agent/.claude/settings.json`. v0.21.4 lets the ModelCatalog probe Foundry deployments, and its supervisor waits up to a minute for the sinks when a run exits. v0.21.5 starts a fresh conversation when the CLI cannot resume the old one. v0.21.6 keeps evictions off a run's pod with a PodDisruptionBudget, which its controller is now allowed to create. v0.21.7 restarts a run once on the recipe's `modelFallback` when the agent CLI fails, and v0.21.8 lets a skill download send a credential. v0.21.9 also starts that second run when gemini-cli fails on an API error, whose exit code the controller took for a signal before. v0.22.0 counts each run's tokens, model cost and pod requests on the controller's `/metrics`, and a failed Agent says when its pod ran out of memory or was evicted. v0.23.0 reads an optional `secret` on a `secrets` entry, the Secret of the run's repository that the floor names for an agent's `config.secrets`.

`npm run minikube-setup` installs this, and `npm run minikube-claude-auth` gives its agents a Claude credential. To move to a newer release, copy the new `deploy/crds/`, update the two image digests in the script, and bump `@re-cinq/agent-contracts`.

On a cluster where another install owns the CRDs, Helm never changes them, and a `helm upgrade` passes `--skip-crds`. On the internal cluster they belong to the ai-agent-subsystem's own Argo application and are upgraded by a release of that repository, never by hand from here.

Where this copy is the only install, apply the new CRDs before the upgrade that brings the new controller, with `kubectl apply --server-side -f deploy/agent-subsystem/crds/`. From v0.14.0 the CRDs store `v1beta1` and still serve `v1alpha1`, so a controller or cluster agent of an older release keeps working against them. The v0.15.0 controller does not work against the old `v1alpha1`-only CRDs.
