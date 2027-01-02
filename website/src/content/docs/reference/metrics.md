---
title: Metrics
description: The Prometheus metrics the api serves, their labels, and how to read them.
wordBudget: 450
sidebar:
  order: 6
---

The api serves its metrics at `GET /metrics` in the Prometheus text format (`text/plain; version=0.0.4`). The route needs no token, like the health routes. With the Prometheus operator in your cluster, set `api.serviceMonitor.enabled` to `true` and the chart adds a ServiceMonitor that scrapes it.

## Runs

| Metric | Labels | What it counts |
| --- | --- | --- |
| `floor_runs_open` | | Runs not finished yet |
| `floor_runs_settled_total` | `outcome` | Settled runs |
| `floor_runs_started_total` | `line_id`, `repo` | Every run ever started |
| `floor_runs_settled_by_line_total` | `line_id`, `pipeline_version`, `outcome` | Settled runs per assembly line |
| `floor_run_duration_seconds` | `line_id`, `pipeline_version`, `outcome` | Histogram of `finished_at - created_at` over settled runs |

`pipeline_version` is the first 12 hex characters of the hash of the line as the run started, so values before and after a change of the line compare.

## Visits

| Metric | Labels | What it counts |
| --- | --- | --- |
| `floor_visits_open` | | Visits with no report yet |
| `floor_visits_overdue` | | Open visits past their deadline |
| `floor_visits_started_total` | `line_id`, `node_id`, `kind`, `repo` | Visits ever opened. `kind` is `agent`, `service`, `human`, or `none` for a marker node |
| `floor_visits_total` | `line_id`, `node_id`, `outcome`, `kind`, `repo` | Finished visits |
| `floor_visit_duration_seconds` | `line_id`, `node_id`, `outcome` | Histogram of `finished_at - opened_at` |
| `floor_visit_retries_total` | `line_id`, `node_id` | Visits with an iteration above 1 |
| `floor_loop_backs_total` | `line_id`, `from_node_id`, `to_node_id` | Visits with an iteration above 1, by the node left and the node entered (cancelled visits left out) |
| `floor_loop_limit_hits_total` | `line_id`, `node_id` | Runs settled as `iteration_max`, by the node of their last finished visit |
| `floor_human_wait_seconds` | `line_id`, `node_id` | Histogram of `finished_at - opened_at` over answered `human` visits, buckets 1 min to about 68 h, doubling (cancelled visits left out) |
| `floor_human_verdicts_total` | `line_id`, `node_id`, `outcome` | Answered `human` visits by the outcome reported, so a rejection rate is a ratio of outcomes (cancelled visits left out) |
| `floor_parks_total` | `line_id`, `node_id`, `reason` | Finished visits whose outcome took an edge into a `human` station or an edge marked `park: true`, by the node of the visit and its outcome as the reason (cancelled visits left out) |
| `floor_visit_model_escalations_total` | `line`, `station`, `from_model`, `to_model` | Visits retried on their fallback model (one `fallback` record each) |

## Cost

| Metric | Labels | What it counts |
| --- | --- | --- |
| `floor_cost_usd_total` | `line_id`, `pipeline_version`, `outcome`, `node_id`, `model`, `repo` | Model spend in US dollars, the same rollup as `GET /costs` |
| `floor_tokens_total` | `line_id`, `pipeline_version`, `outcome`, `node_id`, `model`, `repo`, `kind` | Tokens. `kind` is `in`, `cache_read` for the part of `in` read from the cache, or `out` |
| `floor_visits_missing_cost` | `line_id` | Agent visits that called a model and stated no price |

## Events and the loop

| Metric | Labels | What it counts |
| --- | --- | --- |
| `floor_events_queue_depth` | | Events not yet acked, dead or dropped |
| `floor_events_dead_total` | | Dead events |
| `floor_events_claim_latency_seconds` | | Histogram of `claimed_at - not_before` over events claimed and acked in the last hour |
| `floor_loop_holds_lease` | | 1 if this replica runs the floor's loop, else 0 |

## Reading the numbers

Each api pod reads the numbers from the database again no sooner than a minute after its last read ended, so two replicas can differ by a minute or more. A scrape always gets the last numbers read at once; when the next read is due it starts in the background, and a later scrape gets what it read. Only a scrape with no numbers kept waits for a read, and gets the error if that read fails; a scrape before the next read is due gets `503` until a read succeeds. A read that fails once numbers are kept leaves them in place. `floor_metrics_age_seconds` says how many seconds old the numbers are at this scrape; `floor_loop_holds_lease` is read at each scrape. A metric ending in `_total` is a gauge that counts the rows still stored, not a counter. When old runs are pruned it goes down, and Prometheus reads that as a reset. The histograms are counted from the same rows when the pod reads them and behave the same way.

## Missing a metric?

[Open an issue](https://github.com/re-cinq/floor/issues/new?title=Metric%3A%20) with the number you want to watch and the question it answers.
