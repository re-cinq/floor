# Floor: system specification

## Overview

Floor is a workflow engine for pipelines of AI agents. An **assembly line** is a versioned, content-addressed definition: a graph of nodes and edges. An **assembly run** is one execution of one line. Walking a run opens a **visit** at each node reached; a visit is worked by an agent in a Kubernetes pod, by a service worker, or by a person. Floor stores definitions, decides what happens next and hands out work; it does none of the work itself.

It is a TypeScript (Node >= 22) npm-workspaces monorepo backed by Postgres (pgvector image), deployed as one container image with a Helm chart, and is compatible with the lore platform (vocabulary `Factory ⊃ Floor ⊃ AssemblyLine ⊃ Station ⊃ Agent`).

Components:

- `apps/api`: HTTP routes plus the loop (route, dispatch, sweep). The only app that links the store; `packages/lore-converter` also imports it, for line validation and types.
- `apps/cluster-agent`: one per cluster; claims agent-station work and creates Agent resources in Kubernetes.
- `packages/contracts`: wire and definition types. `packages/client`: typed HTTP client and live socket.
- `packages/assembly-lines`: the pure walk kernel. `packages/store`: Postgres tables and the events queue.
- `packages/station`: SDK for writing service workers. `packages/graph`: graph view. `packages/pipeline`: CLI for pipeline files. `packages/lore-converter`: converts lore assembly lines. `packages/studio`: UI. `packages/docs-reference`: generated reference docs.
- `deploy/` (chart, clusters, agent subsystem), `website/` (documentation site), `examples/`, `plugins/floor`.

## Key capabilities

- Store and version assembly lines by content. ([validated by returns the same hash for the same body put twice](packages/store/src/definitions.test.ts#L11))
- Accept events (`POST /events`), route each to start a new run or join the open run on its subject.
- Replay visits to derive run status, bag, current node and cost; open the next visit and freeze its brief.
- Dispatch work through a tagged queue that workers claim by offering tags (`FOR UPDATE SKIP LOCKED`). ([validated by never claims the same row twice at once, even under concurrent callers (FOR UPDATE SKIP LOCKED)](packages/store/src/events.test.ts#L113))
- Run agent stations in pods (briefs, turns, costs and files posted to a sink), service stations as functions, and human steps.
- Sweep stuck or abandoned visits; issue short-lived git credentials to pods.
- Live updates over a socket; CLI and client for authoring, linting and running pipelines.

## Core data model

Nine Postgres tables in `packages/store`, centred on assembly lines (definitions), assembly runs, visits and the events queue (dispatches). Visits are the source of truth; run status, bag, current node and cost are never stored but derived by replay. Events are how visits change. Details: `docs/assembly_run_storage.md`.

## User roles

- Pipeline author: writes pipeline, agent and collection files and lints them with the pipeline CLI.
- Operator: deploys the chart, runs the cluster agent, manages gateway keys and cluster auth.
- Station developer: writes service workers with the station SDK, in any language over HTTP.
- Reviewer / human worker: completes human visits.
- Integrations (lore, schedules): post events to the API.
- Maintainer: releases by tag.

## Business rules

- Floor holds no provider client (no Kubernetes, GitHub, chat in the core).
- Floor never calls out; workers pull from the queue (the exception is a pod's git credential).
- No code of ours runs inside an agent pod.
- A run's derived state is computed from its visits and never persisted.
- Writing a report and advancing the walk happen in one transaction.
- A run is one line; one line has many runs; one open run per subject. ([validated by joins the open run already holding the subject, rather than starting a second one](packages/store/src/assembly-run-store.test.ts#L53))
- Releases: a `vX.Y.Z` tag on a commit on `main` publishes the image, chart and npm packages after the CI gates rerun; npm versions are permanent.
- The image carries no native-binding runtime dependency and is built for amd64 and arm64.

## Success metrics

- Every pull request passes per-workspace tests, typecheck, lint, generated-docs check, example lint and release-script tests.
- Runs settle deterministically from their visits; no run is lost to a dropped worker (sweep reclaims it).
- Every workspace resolves inside the built image (`scripts/check-image.sh`) and the chart validates (`scripts/check-chart.sh`).
- Documentation and generated field tables stay in sync with the code (`npm run docs:check`).
