#!/usr/bin/env bash
# Acceptance tests for per-cluster token installation in deploy/chart (issue #214).
set -euo pipefail

cd "$(dirname "$0")/.."
CHART="deploy/chart"
export KUBECONFIG="/dev/null"

say() {
  echo ""
  echo "== $*"
}

fail() {
  echo "FAILED: $*" >&2
  exit 1
}

render() {
  helm template floor "${CHART}" "$@"
}

extract_token_env() {
  awk '/- name: FLOOR_CLUSTER_AGENT_TOKEN$/{c=5} c && c--'
}

assert_secret_ref() {
  local label="$1"
  local expected_secret="$2"
  local expected_key_pattern="$3"
  local token_env="$4"
  local cleaned

  cleaned="$(tr -d '"' <<<"${token_env}")"
  grep -qE "^[[:space:]]+name: ${expected_secret}$" <<<"${cleaned}" || fail "${label}: expected Secret ${expected_secret}, got: ${token_env}"
  grep -qE "^[[:space:]]+key: ${expected_key_pattern}$" <<<"${cleaned}" || fail "${label}: expected key matching ${expected_key_pattern}, got: ${token_env}"
}

say "satellite install renders with clusterAgent.existingSecret and no api.existingSecret or postgres values"
satellite_args=(
  --set version=test
  --set api.enabled=false
  --set clusterAgent.enabled=true
  --set clusterAgent.floorUrl=http://floor.example.com
  --set clusterAgent.existingSecret=floor-cluster-secret
)
satellite_render="$(render "${satellite_args[@]}")" || fail "helm template failed for satellite install with clusterAgent.existingSecret and no api/postgres values"
helm lint "${CHART}" "${satellite_args[@]}" >/dev/null || fail "helm lint failed for satellite install with clusterAgent.existingSecret and no api/postgres values"

token_env="$(extract_token_env <<<"${satellite_render}")"
assert_secret_ref "satellite install" "floor-cluster-secret" "token" "${token_env}"

if grep -qE '^kind: Job$' <<<"${satellite_render}"; then
  fail "satellite install rendered a Job though api.enabled=false"
fi
if grep -qE '^  name: floor-postgres$' <<<"${satellite_render}"; then
  fail "satellite install rendered a floor-postgres Secret though api.enabled=false and no postgres values were set"
fi
if grep -qE '^  name: floor-hooks$' <<<"${satellite_render}"; then
  fail "satellite install rendered a floor-hooks ServiceAccount though api.enabled=false"
fi

say "clusterAgent.tokenKey overrides the Secret key read by FLOOR_CLUSTER_AGENT_TOKEN"
custom_key_render="$(render "${satellite_args[@]}" --set clusterAgent.tokenKey=clusterToken)" || fail "helm template failed with clusterAgent.tokenKey set"
custom_token_env="$(extract_token_env <<<"${custom_key_render}")"
assert_secret_ref "custom tokenKey" "floor-cluster-secret" "clusterToken" "${custom_token_env}"

say "clusterAgent falls back to api.existingSecret serviceToken when clusterAgent.existingSecret is unset"
fallback_render="$(render --set version=test --set api.enabled=false --set api.existingSecret=floor-api-secret --set clusterAgent.enabled=true --set clusterAgent.floorUrl=http://floor.example.com)" || fail "helm template failed for satellite fallback with api.existingSecret and no postgres values"
fallback_token_env="$(extract_token_env <<<"${fallback_render}")"
assert_secret_ref "fallback to api.existingSecret" "floor-api-secret" "serviceToken" "${fallback_token_env}"

say "clusterAgent.enabled with api.enabled=false refuses when neither clusterAgent.existingSecret nor api.existingSecret is set"
if render --set version=test --set api.enabled=false --set clusterAgent.enabled=true --set clusterAgent.floorUrl=http://floor.example.com >/dev/null 2>&1; then
  fail "expected refusal when clusterAgent.enabled=true and neither clusterAgent.existingSecret nor api.existingSecret is set"
fi

say "api.enabled=true refuses clusterAgent.existingSecret in place of api.existingSecret"
if api_err="$(render --set version=test --set api.enabled=true --set api.baseUrl=http://floor.example.com --set postgres.existingSecret=floor-postgres-secret --set clusterAgent.enabled=true --set clusterAgent.existingSecret=floor-cluster-secret 2>&1)"; then
  fail "expected refusal when api.enabled=true has clusterAgent.existingSecret but no api.existingSecret"
fi
grep -qF 'api.existingSecret is required' <<<"${api_err}" || fail "unexpected refusal message when api.enabled=true without api.existingSecret: ${api_err}"

say "default install (api.enabled=true) still uses api.existingSecret, runs migrations, and requires postgres"
default_render="$(render -f "${CHART}/ci/values-both.yaml")" || fail "helm template failed for default ci/values-both.yaml"
default_token_env="$(extract_token_env <<<"${default_render}")"
assert_secret_ref "default install" "floor-api-secret" "serviceToken" "${default_token_env}"
grep -qE '^[[:space:]]+name: floor-migrate$' <<<"${default_render}" || fail "default install no longer renders floor-migrate Job"
grep -qE '^[[:space:]]+name: floor-api$' <<<"${default_render}" || fail "default install no longer renders floor-api Deployment"

inline_pg_render="$(render --set version=test --set api.enabled=true --set api.baseUrl=http://floor.example.com --set api.existingSecret=floor-api-secret --set postgres.host=db.example.com --set postgres.database=floor --set postgres.user=floor --set postgres.password=secret)" || fail "helm template failed for default install with inline postgres values"
grep -qE '^[[:space:]]+name: floor-postgres$' <<<"${inline_pg_render}" || fail "default install with inline postgres values no longer renders floor-postgres Secret"
grep -qE '^[[:space:]]+name: floor-migrate$' <<<"${inline_pg_render}" || fail "default install with inline postgres values no longer renders floor-migrate Job"

if pg_err="$(render --set version=test --set api.enabled=true --set api.baseUrl=http://floor.example.com --set api.existingSecret=floor-api-secret --set clusterAgent.enabled=false 2>&1)"; then
  fail "expected postgres refusal when api.enabled=true and no postgres values are set"
fi
grep -qF 'postgres: set postgres.existingSecret' <<<"${pg_err}" || fail "unexpected refusal message when api.enabled=true without postgres: ${pg_err}"

say "satellite install refuses an empty clusterAgent.tokenKey"
if key_err="$(render "${satellite_args[@]}" --set clusterAgent.tokenKey= 2>&1)"; then
  fail "expected refusal when clusterAgent.existingSecret is set with an empty clusterAgent.tokenKey (FLOOR_CLUSTER_AGENT_TOKEN would read key \"\")"
fi
grep -qF 'clusterAgent.tokenKey' <<<"${key_err}" || fail "unexpected refusal message for an empty clusterAgent.tokenKey: ${key_err}"

say "all chart cluster-token acceptance checks passed"
