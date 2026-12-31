# Floor: system specification

## Overview

Floor is a workflow engine for pipelines of AI agents. An **assembly line** is a versioned, content-addressed definition: a graph of nodes and edges. An **assembly run** is one execution of one line. Walking a run opens a **visit** at each node reached, other than the exit and the fail node; a visit is worked by an agent in a Kubernetes pod (or by a command line tool on the same machine, on a local floor), by a service worker, or by a person, and the visit of a marker, a node with no station, reports `success` at once. Floor stores definitions, decides what happens next and hands out work; it does none of the work itself.

It is a TypeScript (Node >= 22) npm-workspaces monorepo backed by Postgres (pgvector image), deployed as one container image with a Helm chart, and is compatible with the lore platform (vocabulary `Factory ⊃ Floor ⊃ AssemblyLine ⊃ Station ⊃ Agent`).

Components:

- `apps/api`: HTTP routes plus the loop (route, dispatch, sweep). The only app that links the store; `packages/lore-converter` also imports it, for line validation and types, and `packages/studio` imports it for the floor it embeds.
- `apps/cluster-agent`: one per cluster; claims agent-station work and creates Agent resources in Kubernetes.
- `packages/contracts`: wire and definition types. `packages/client`: typed HTTP client and live socket.
- `packages/assembly-lines`: the pure walk kernel. `packages/store`: Postgres tables and the events queue.
- `packages/agent-runner`: the claim loop a cluster agent and the local agents share. `packages/station`: SDK for writing service workers. `packages/graph`: graph view. `packages/pipeline`: CLI for pipeline files. `packages/lore-converter`: converts lore assembly lines. `packages/studio`: UI. `packages/docs-reference`: generated reference docs.
- `deploy/` (chart, clusters, agent subsystem), `website/` (documentation site), `examples/`, `plugins/floor`.

## Key capabilities

- Store and version assembly lines by content.
- Accept events (`POST /events`), route each to the waiting human visits it answers and to the lines that start on it, where it starts a new run or joins the open run that holds its subject in the same repository.
- Replay a run's visits to derive its bag and its current node, and sum its visits' records for its cost; open the next visit and freeze its brief.
- Dispatch work through a tagged queue that workers claim by offering tags (`FOR UPDATE SKIP LOCKED`). ([validated by never claims the same row twice at once, even under concurrent callers (FOR UPDATE SKIP LOCKED)](packages/store/src/events.test.ts#L113))
- Run agent stations in pods (each made from the brief of its visit; turns, costs and file events are posted to the visit's sink, and files are uploaded as blobs), service stations as functions, and human steps.
- Sweep stuck or abandoned visits; hand a pod the git credential that the configured provider issues for a repository its visit needs.
- Live updates over two sockets, one for a run and one for the list of runs; CLI and client for authoring, linting and running pipelines.

## Core data model

Thirteen Postgres tables, created by the migrations in `packages/store`, centred on assembly lines (definitions), assembly runs, visits and the events queue (dispatches). Visits are the source of truth; the bag, the current node and the cost of a run are never stored but derived from its visits and their records, and the run's own row holds only what a start gave it and, once it settles, its outcome, its reason and when it finished. Events are how visits change. Details: `docs/assembly_run_storage.md`.

## User roles

- Pipeline author: writes pipeline, agent and collection files and lints them with the pipeline CLI.
- Operator: deploys the chart, runs the cluster agent, manages gateway keys and cluster auth.
- Station developer: writes service workers with the station SDK, or in any language over HTTP.
- Reviewer / human worker: completes human visits.
- Integrations (lore, webhooks): post events to the API. A schedule posts nothing: the floor enqueues its ticks itself.
- Maintainer: releases by tag.

## Business rules

The behaviour of the engine is specified in `specs/`, one folder per area, each with a model that `npm run specs:check` checks, and `specs/principles/` holds the rules below about the engine, or names the spec that owns one.

- Floor holds no provider client: it has no client for Kubernetes, for GitHub or for a chat service, so only a worker that claimed a dispatch creates an `Agent` resource.
- Floor calls no worker; workers pull from the queue. The only call Floor makes to anything outside itself is to the git credential provider, when a pod asks for a credential.
- No code of Floor runs inside an agent pod.
- The bag, the current node and the cost of a run are computed from its visits and never stored.
- Writing a report and advancing the walk happen in one transaction.
- A run executes one line and keeps it; one line has many runs; at most one open run holds a subject in one repository. ([validated by joins the open run already holding the subject, rather than starting a second one](packages/store/src/assembly-run-store.test.ts#L53))
- Releases: a `vX.Y.Z` tag on a commit on `main` publishes the image and the chart and stages the npm packages, which a maintainer approves, after the CI gates rerun; npm versions are permanent.
- The image carries no native-binding runtime dependency and is built for amd64 and arm64.

## Success metrics

- Every pull request passes per-workspace tests, typecheck, lint, generated-docs check, example lint, the spec models check (`npm run specs:check`) and release-script tests.
- Runs settle deterministically from their visits; no run is lost to a dropped worker (another worker claims its dispatch once five minutes pass without a renewal of the claim, and the sweeper fails a visit past its deadline).
- Every workspace resolves inside the built image (`scripts/check-image.sh`) and the chart validates (`scripts/check-chart.sh`).
- Documentation and generated field tables stay in sync with the code (`npm run docs:check`).
