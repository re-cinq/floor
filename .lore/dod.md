# Definition of Done

> A second cluster is installed today as the floor chart with `api.enabled=false`. It still needs `api.existingSecret` (the cluster agent reads the api's `serviceToken`) and the Postgres values (`website/src/content/docs/reference/install.md`). With per-cluster tokens, a satellite should need neither.

**Strategy: `direct`** — `helm template` and `helm lint` against `deploy/chart` already provide the real chart rendering seam; `apps/cluster-agent` already sends `FLOOR_CLUSTER_AGENT_TOKEN` as its Bearer token and calls only routes opened to cluster tokens in #210.

The red bar is CI's to show (`helm` is not installed in this pod); the `helm chart` job in `.github/workflows/ci.yml` (`bash scripts/check-chart.sh`) runs the acceptance tests on every push.

## Done when these pass

- [x] **satellite install renders with clusterAgent.existingSecret and no api.existingSecret or postgres values** — `helm template` and `helm lint` succeed with `api.enabled=false`, `clusterAgent.existingSecret` set, and neither `api.existingSecret` nor `postgres.*`; `FLOOR_CLUSTER_AGENT_TOKEN` reads from that Secret and no `Job` or `floor-postgres` Secret is rendered
  `scripts/chart-cluster-token.acceptance.test.sh`
- [x] **clusterAgent.tokenKey overrides the Secret key** — `FLOOR_CLUSTER_AGENT_TOKEN` reads the key named by `clusterAgent.tokenKey` from `clusterAgent.existingSecret`
  `scripts/chart-cluster-token.acceptance.test.sh`
- [x] **fallback to api.existingSecret and refusal when neither secret is set** — when `clusterAgent.existingSecret` is unset, `FLOOR_CLUSTER_AGENT_TOKEN` falls back to `api.existingSecret` (`serviceToken`); when neither is set and `clusterAgent.enabled=true`, rendering refuses
  `scripts/chart-cluster-token.acceptance.test.sh`
- [x] **default install renders identically to before** — `ci/values-both.yaml` and inline `postgres.*` with `api.enabled=true` continue to render `floor-api`, `floor-migrate`, `floor-postgres`, and `FLOOR_CLUSTER_AGENT_TOKEN` from `api.existingSecret`/`serviceToken`, and `api.enabled=true` without `postgres.*` still refuses
  `scripts/chart-cluster-token.acceptance.test.sh`

## Facets

- [x] Add `clusterAgent.existingSecret` and `clusterAgent.tokenKey` (with a non-empty default key) in `deploy/chart/values.yaml`
- [x] Update `deploy/chart/templates/cluster-agent-deployment.yaml` so `FLOOR_CLUSTER_AGENT_TOKEN` reads `clusterAgent.existingSecret` / `clusterAgent.tokenKey` when set and falls back to `api.existingSecret` / `serviceToken`
- [x] Update `deploy/chart/templates/_checks.tpl` so `postgres.*` is required only when `api.enabled` is true, and when `api.enabled=false` and `clusterAgent.enabled=true` either `clusterAgent.existingSecret` or `api.existingSecret` satisfies the token requirement
- [x] Gate `deploy/chart/templates/migration-job.yaml`, `deploy/chart/templates/postgres-secret.yaml`, and `deploy/chart/templates/hooks-serviceaccount.yaml` on `api.enabled` so `api.enabled=false` renders no database Secret or migration Job
- [x] Update `deploy/chart/ci/values-cluster-agent-only.yaml`, `deploy/chart/README.md`, and the `postgres incomplete` refusal check in `scripts/check-chart.sh` (`api.enabled=true` without postgres)
- [x] Update `website/src/content/docs/reference/install.md` (values table + second-cluster `POST /clusters` + Secret + install instructions), `website/src/content/docs/reference/http-api.md` (cluster token row in the auth table and `Who` column), and `docs/assembly_run_storage.md` ("Distribution and presence")
- [x] Refuse an empty `clusterAgent.tokenKey` at render time (`_checks.tpl`)

## Out of scope

- Changes to `apps/cluster-agent` or `apps/api` authentication/route scoping (already completed in #210)
- Adding automated Markdown prose assertions in tests (docs are validated by CI link checks and review)
