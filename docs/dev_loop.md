# Development loop

Decided 2026-09-27: a dev machine runs minikube. An agent visit is a Kubernetes pod everywhere, so there is one execution path. Hot reload must work for everything a developer edits.

## The shape, copied from lore's `npm start`

Only what must be in a cluster is in the cluster. Everything a developer edits runs on the host, where a file save restarts it in under a second.

| piece | where it runs in dev | reload |
|---|---|---|
| Postgres | a container, data in a git-ignored bind mount | none needed |
| the floor (API + loop) | host | `tsc --watch` recompiles, `node --watch dist/` restarts |
| the cluster agent | host, with a kubeconfig holding only the minikube context | same pair |
| service stations | host, claiming from the queue | same pair |
| the ai-agent-subsystem | minikube, installed from the manifests vendored in `deploy/agent-subsystem/` | not ours to edit |
| agent pods | minikube | every visit is a new pod |

None of our code runs inside a pod, so nothing of ours needs reloading there. A prompt or a station definition is data, and saving a new version takes effect on the next visit.

Pods reach back to the host at `host.minikube.internal`. Blob URLs and the sink resolve there in dev. That is one setting, the floor's public base URL. Service stations and the cluster agent only call out to the floor, so they need no address of their own.

## One command

```
npm start
```

In order, it starts Postgres, installs the ai-agent-subsystem into minikube if that has not been done, builds once, then starts a compiler and a process for each app, both watching. `Ctrl-C` stops the host processes and leaves Postgres and minikube up, so the next start is fast. Each step can be run again.

A change in a package restarts every app made of it. A restart gives the lease up and takes it again, so the loop is never left without an owner.

| setting | what it does |
|---|---|
| `PORT` | the API's port, `8180` when unset. `8080` is lore's floor, and the two run side by side |
| `FLOOR_AGENTS=0` | no cluster agent and no minikube, for work that never reaches an agent |
| `FLOOR_AGENTS=local` | no minikube: agent visits run `claude`, `codex` or `gemini` on this machine, see below |
| `FLOOR_SETUP=1` | runs the minikube setup again |

The floor's token is `floor-dev-token` unless `.env.local` sets `FLOOR_SERVICE_TOKEN`.

## Agents on this machine

`FLOOR_AGENTS=local npm start` swaps the cluster agent for the local agents: the same claim loop, with a launcher that runs each agent visit's CLI on the host, in `.floor-agents/<visit id>`. There is no pod and no minikube, so the floor's public base URL is `http://localhost:<PORT>`. It is for trying a line quickly. The pod path stays the one that matches production.

`Ctrl-C` stops the local agents and with them every agent CLI still running. Nothing more is posted for such a visit, so it stays open at the floor until its deadline.

| setting | what it does |
|---|---|
| `FLOOR_LOCAL_CHECKOUTS` | `repoUrl=folder` pairs, comma-separated. A git need is linked to its repository's folder and never cloned. A repository with no pair fails the visit |
| `FLOOR_LOCAL_AGENTS_PERMISSION` | `acceptEdits` (the default) or `bypass` |
| `FLOOR_LOCAL_AGENTS_GIT_AND_GH=1` | under `acceptEdits`, lets the agent run `git` and `gh`: allowed tools for claude, network access in codex's sandbox. `bypass` already allows both |
| `FLOOR_LOCAL_AGENTS_ROOT` | where the visit folders go, `.floor-agents` by default |
| `FLOOR_CLUSTER_ID` | the cluster the local agents register as, `local` by default |

The CLIs use your own login, so no secret is set up. `packages/agent-runner/README.md` says what the launcher does with needs and produces.

## The other commands

| command | what it does |
|---|---|
| `npm run db:up` | Postgres in a container, on :5433 |
| `npm test -w @floor/store` | the store suites on the in-memory store, no Docker; `FLOOR_TEST_PG=1` runs them on Postgres too (after `npm run db:up`), as CI does |
| `npm test -w <workspace>` | every vitest run keeps its temp files in one folder of its own, `<tmp>/floor-test-*` (`scripts/test-tmpdir.mjs`, the `globalSetup` of each package), removed when the run ends, so tests leave nothing behind in `/tmp` |
| `npm run studio:dev -- <collection>` | Studio on a collection, reloading on save: the page on the Vite dev server, the backend and the packages it bundles rebuilt and restarted. Prints the url with its token; see `packages/studio/README.md` |
| `npm run minikube-setup` | installs the ai-agent-subsystem into minikube, in the floor's own namespace `floor-agents`, beside any other install, then runs the next command |
| `npm run minikube-claude-auth` | gives the agents a Claude credential, either an API key or your own subscription through `claude setup-token`. Run again when a token expires |
| `npm run minikube-gemini-auth` | gives the agents a Gemini API key, beside their Claude credential |
| `floor-pipeline` | a pipeline as one YAML file. `export` one or all from a floor, `import` one, `migrate` a folder in order, see `packages/pipeline` |
| `scripts/walk.sh` | boots a floor of its own and walks a run through a service station, over HTTP |
| `scripts/walk-agent.sh` | boots a floor and a cluster agent of its own and walks a run through a real agent pod, watching it over the live channel |
| `scripts/walk-chart.sh` | installs the whole chart in a namespace of its own in minikube, from an image built of this checkout. That is two api replicas, the cluster agent, the subsystem's controller, the network policy, and a pipeline seeded by the chart's Job. It walks one run through a real pod, watches it live, and removes everything. `FLOOR_WALK_KEEP=1` keeps it |
| `scripts/watch-run.mjs` | watches one run of a running floor as it happens, one line per frame: `FLOOR_SERVICE_TOKEN=<token> node scripts/watch-run.mjs <floor url> <run id>` |
| `scripts/walk-gemini.sh` | the same walk on a Gemini model, with a gcloud login and no API key. A relay on this machine asks Vertex AI as you, and the pod holds a key for that walk alone |
| `scripts/walk-git.sh` | walks a run whose station writes to a repository. git in the pod asks the floor for its credential |

Setup pins a kubeconfig to the minikube context, so neither it nor the cluster agent can act on whatever cluster `kubectl` points at. The store and api test suites run in databases of their own, one per vitest worker, dropped when the run ends. They truncate their tables, which would delete a running floor's runs from under it.

## Alternatives considered

| option | why not |
|---|---|
| everything in minikube, synced by Skaffold or Tilt | production-like, but a save goes through sync and an in-container restart. Slower, and one more tool to learn |
| in-cluster services intercepted to local processes (Telepresence, mirrord) | solves the same problem as running on the host, with more moving parts |

## What dev does not cover

Network policy, ingress, several clusters with different tags, and the bucket blob adapter are not exercised on a dev machine. Those belong to a CI environment that deploys the real charts.
