# AGENTS.md

Floor is a workflow engine for pipelines of AI agents: a TypeScript npm-workspaces monorepo (Node >= 22) with a Postgres-backed API, a cluster agent, a station SDK and supporting packages.

## Context loading order

Read these first, in order:

1. `README.md`: the model (assembly line = definition, assembly run = execution, visit = unit of work), the invariants and the map of packages.
2. `docs/README.md`: index of the design pages.
3. `docs/decisions.md`: calls made while building; check before reversing anything.
4. `docs/assembly_run_storage.md` and `docs/api_sketch.md`: storage, routing, dispatch, events and every endpoint.
5. `docs/dev_loop.md` and `docs/releasing.md` when touching local setup, CI or releases.
6. The README of the package you are changing (`packages/*/README.md`, `deploy/chart/README.md`).
7. `CLAUDE.md`, if present, written by the owners; it takes precedence.

Layout: `apps/api` (HTTP routes and the loop; the only app that links the store, which `packages/lore-converter` also imports for line validation), `apps/cluster-agent`, `packages/{contracts,client,assembly-lines,graph,store,station,lore-converter,pipeline,studio,docs-reference,agent-runner}`, `deploy/` (Helm chart, clusters, agent subsystem), `website/` (docs site), `examples/`, `plugins/floor`, `scripts/`.

Invariants (from the README) that changes must not break:

- Floor holds no provider client (no Kubernetes, GitHub or chat code in the core).
- Floor never calls out; workers pull work from the queue.
- No code of ours runs inside an agent pod.
- Visits are the truth; run status, bag, current node and cost are derived by replay, never stored.

## Workflow commands

Run from the repository root.

- Install: `npm ci --ignore-scripts`
- Build (required before tests; cross-package suites import `dist`): `npm run build`
- Test everything: `npm test`; one workspace: `npm run test -w @floor/api` (vitest)
- Release script tests: `npm run test:scripts`
- Spec models: `npm run specs:check` (needs Maude; see `specs/README.md`), and `npm run specs:index` after a model is added or moved
- Typecheck: `npm run typecheck`
- Lint: `npm run lint` (autofix: `npm run lint:fix`)
- Generated docs: `npm run docs:generate`; verify with `npm run docs:check`
- Local database for the store and api suites: `npm run db:up` (Postgres on 5433), `npm run db:migrate`
- Run the stack locally: `npm start` (see `docs/dev_loop.md`)
- Container image: `docker build -t floor .` (one image for all apps; the chart picks the command)
- Deploy: a tag `vX.Y.Z` publishes the image, chart and npm packages (`docs/releasing.md`); a merge to `main` builds the image and Argo CD deploys per `deploy/chart/README.md`.

## Commit conventions

Short, factual, imperative subject lines that say what changed and why. No version-bump commits (versions come from tags). Keep commits focused; do not mix generated-docs changes with unrelated edits.

## Pull request requirements

- Use `.github/PULL_REQUEST_TEMPLATE.md`; the description must contain `## Why`, `## What Changed` and `## Testing` (checked by `pr-description-check.yml`).
- CI (`ci.yml`) must pass: per-workspace tests, typecheck, lint, `docs:check`, example-collection lint and release-script tests.
- `main` takes pull requests only.
- Record non-obvious design calls in `docs/decisions.md`; update the docs that the code's comments point at.

## Compliance constraints

- Never commit secrets; `.env.local.example` lists the variables, real values stay local.
- Dependency lifecycle scripts are disabled in CI (`--ignore-scripts`); do not rely on them.
- No runtime dependency may carry a native binding (`scripts/check-lockfile-portable.mjs`); the image is built for amd64 and arm64.
- Published npm versions cannot be withdrawn; do not alter release scripts without running `npm run test:scripts`.
- The repository is licensed per `LICENSE` and `NOTICE`; keep headers and notices intact.
