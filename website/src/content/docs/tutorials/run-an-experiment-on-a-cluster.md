---
title: Run an experiment on a cluster
description: Connect Studio to a floor on Kubernetes, with or without a public address, and run an experiment's cells there instead of on your machine.
wordBudget: 600
sidebar:
  order: 10
---

**Runs on** offers only **This machine** until you tell Studio which floors exist. Studio does not read your kubectl contexts: it lists the clusters of the floors in `floors.json`. Here you will connect one and move an [experiment](/floor/tutorials/compare-models-on-a-station/) to it.

You need a [floor installed on a cluster](/floor/reference/install/), its service token, and an experiment. The commands assume the Helm release `floor` in the namespace `floor`, with the token in the Secret `floor-api`; change them to match your install.

## 1. Reach the floor

If the floor has a URL your machine can open, use that and go to step 2. Otherwise forward its Service, and leave this running:

```sh
kubectl -n floor port-forward svc/floor-api 8080:8080
```

For a private cluster, open your VPN or bastion tunnel first. Check that the floor answers:

```sh
curl http://127.0.0.1:8080/readyz
```

## 2. List the floor

Create `~/.config/floor-studio/floors.json`, or `$XDG_CONFIG_HOME/floor-studio/floors.json` if you set that variable:

```json title="floors.json"
[{ "name": "staging", "url": "http://127.0.0.1:8080", "token_env": "STAGING_FLOOR_TOKEN" }]
```

`token_env` is the name of an environment variable, never the token itself.

## 3. Start Studio with the token

Studio reads the variable from its own environment, so stop it if it is running. Export the token, and every `${NAME}` the line's agent files use, such as `AGENT_IMAGE`, then start it:

```sh
export STAGING_FLOOR_TOKEN=$(kubectl -n floor get secret floor-api -o jsonpath='{.data.serviceToken}' | base64 -d)
export AGENT_IMAGE=<an image the cluster can pull>
npx @re-cinq/floor-studio .
```

The service token can start and cancel runs on that floor. Keep it out of files you commit.

## 4. Point the experiment at the cluster

On the experiment's **Edit** tab, pick `staging / <cluster>` under **Runs on**. In **Experiment JSON**, set `subject.repo` to a URL the cluster can clone, starting with `https://`, `ssh://` or `git@`. A local path is refused.

The agent's pod needs push access to that repository, and so do you: each cell pushes a branch, which Studio fetches with your git credentials, scores, and deletes.

Pods can read every commit on that remote. Studio also fetches each task's `reference_sha` from it, so push that commit there too, or the cell gets a `score_error`; an agent could then find the answer. Only an experiment without `reference_sha` and `acceptance` can use a dedicated remote that holds just the `start_sha` commits.

Press **Save**, then **Start** on **Plan**. Keep the tunnel open until the cells finish: a cell becomes an `error` when Studio cannot reach the floor for 2 minutes.

## When it does not work

| What you see | Cause and fix |
|---|---|
| Only **This machine**, and no message | `floors.json` is missing or is an empty list, or the floor has no registered cluster. Check the path in step 2. |
| `floors.json is not a list of { name, url, token_env }` | The file is not valid JSON, or an entry lacks one of the three strings. |
| `STAGING_FLOOR_TOKEN is not set` | Studio started without the variable. Export it in the same shell and restart Studio. |
| `staging cannot be reached` | The floor did not answer within 5 seconds, or refused the token. Check the port-forward, the tunnel and the token. |
| The cluster is greyed out with `last seen` | Its cluster agent has not asked the floor for work in the last 10 seconds. Check that its pod is running. |
| `<repo> is a local path: a cluster needs a repository it can clone` | Set `subject.repo` to a remote URL. |
| `no worker on cluster <cluster> of floor staging claimed the visit within 10 minutes` | The cluster agent stopped taking work. Check its logs, then press **Rerun errors**. |
