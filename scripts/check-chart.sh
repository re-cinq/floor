#!/usr/bin/env bash
# Lints and renders deploy/chart against a minimal values file for each of: both apps, API only,
# and cluster agent only. Also asserts every install-time refusal actually fires, and
# that no rendered ConfigMap or values.yaml default carries a password/token/secret.
set -euo pipefail

cd "$(dirname "$0")/.."
CHART="deploy/chart"

# Never touch a real cluster, even read-only: agent-secrets.yaml's `lookup` call would otherwise
# reach whatever kube context happens to be current. An unreachable KUBECONFIG makes `lookup`
# fail closed and return empty, exactly like offline `helm template` already documents.
export KUBECONFIG="/dev/null"

say() { printf '\n== %s\n' "$*"; }
fail() { printf 'FAILED: %s\n' "$*" >&2; exit 1; }

for scenario in both api-only cluster-agent-only seeded; do
  say "helm template: ${scenario}"
  helm template floor "${CHART}" -f "${CHART}/ci/values-${scenario}.yaml" >/dev/null
  helm lint "${CHART}" -f "${CHART}/ci/values-${scenario}.yaml"
done

say "helm template: subsystem enabled"
subsystem_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true)"

say "the subsystem defaults to v0.24.1, controller and agent image alike"
grep -qF 'image: ghcr.io/re-cinq/ai-agent-controller:v0.24.1' <<<"${subsystem_render}" \
  || fail "the controller image is not ai-agent-controller:v0.24.1"
grep -qF 'value: ghcr.io/re-cinq/ai-agent:v0.24.1' <<<"${subsystem_render}" \
  || fail "AGENT_IMAGE is not ai-agent:v0.24.1"

say "the api asks the provider it was given for git credentials"
helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" \
  --set api.gitCredentialUrl=http://lore/git-credentials \
  | grep -qF 'value: "http://lore/git-credentials"' \
  || fail "api.gitCredentialUrl did not reach the api"

say "the api asks nobody for git credentials by default"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF FLOOR_GIT_CREDENTIAL_URL; then
  fail "FLOOR_GIT_CREDENTIAL_URL is set though no provider was given"
fi

say "the api presents its own token to the provider, from a Secret"
helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" \
  --set api.gitCredentialUrl=http://lore/git-credentials \
  | grep -A4 'name: FLOOR_GIT_CREDENTIAL_TOKEN' | grep -qF secretKeyRef \
  || fail "FLOOR_GIT_CREDENTIAL_TOKEN is not a secretKeyRef though a provider was given"

say "the api carries no git credential token without a provider"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF FLOOR_GIT_CREDENTIAL_TOKEN; then
  fail "FLOOR_GIT_CREDENTIAL_TOKEN is set though no provider was given"
fi

say "the api reads its gateway keys from the Secret it was given, and never from a value"
gateway_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set api.gatewayKeysSecret.name=floor-gateway-keys)"
grep -A4 'name: FLOOR_GATEWAY_SIGNING_KEY' <<<"${gateway_render}" | grep -qF 'key: gatewaySigningKey' \
  || fail "FLOOR_GATEWAY_SIGNING_KEY is not read from the gateway keys Secret"
grep -A5 'name: FLOOR_GATEWAY_RETIRED_KEYS' <<<"${gateway_render}" | grep -qF 'optional: true' \
  || fail "FLOOR_GATEWAY_RETIRED_KEYS is not an optional key of the gateway keys Secret"

say "the api carries no gateway keys by default"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF FLOOR_GATEWAY_; then
  fail "a gateway key variable is set though no Secret was given"
fi

assert_refusal() {
  local name="$1"
  local expected="$2"
  shift 2
  local out
  if out="$(helm template floor "${CHART}" "$@" 2>&1)"; then
    fail "${name}: expected a refusal, but helm template succeeded"
  fi
  grep -qF "${expected}" <<<"${out}" || fail "${name}: refusal fired, but without the expected message (${expected})
${out}"
  say "refused as expected: ${name}"
}

assert_refusal "postgres incomplete" \
  "postgres: set postgres.existingSecret" \
  --set version=t --set api.enabled=true --set api.baseUrl=http://x --set api.existingSecret=s --set clusterAgent.enabled=false

assert_refusal "api.enabled without api.baseUrl" \
  "api.baseUrl is required" \
  --set version=t --set postgres.existingSecret=s --set postgres.secretKey=k \
  --set api.enabled=true --set api.baseUrl="" --set clusterAgent.enabled=false

assert_refusal "clusterAgent.enabled without clusterAgent.floorUrl, api disabled" \
  "clusterAgent.floorUrl is required" \
  --set version=t --set postgres.existingSecret=s --set postgres.secretKey=k \
  --set api.enabled=false --set clusterAgent.enabled=true

assert_refusal "unsupported subsystem.version" \
  "subsystem.version" \
  --set version=t --set postgres.existingSecret=s --set postgres.secretKey=k \
  --set api.enabled=false --set clusterAgent.enabled=false \
  --set subsystem.enabled=true --set subsystem.version=v0.0.1

assert_refusal "empty version" \
  "version is required" \
  --set version="" --set postgres.existingSecret=s --set postgres.secretKey=k \
  --set api.enabled=false --set clusterAgent.enabled=false

assert_refusal "api.enabled without api.existingSecret" \
  "api.existingSecret is required" \
  --set version=t --set postgres.existingSecret=s --set postgres.secretKey=k \
  --set api.enabled=true --set api.baseUrl=http://floor --set clusterAgent.enabled=false

for claim_rest in claimIdleMs claimMaxIdleMs; do
  for not_milliseconds in 0 -5 abc 2.5; do
    assert_refusal "clusterAgent.${claim_rest} of ${not_milliseconds}" \
      "clusterAgent.${claim_rest} is a positive whole number of milliseconds" \
      -f "${CHART}/ci/values-both.yaml" --set "clusterAgent.${claim_rest}=${not_milliseconds}"
  done
  for too_long in 2147483648 99999999999999999999; do
    assert_refusal "clusterAgent.${claim_rest} of ${too_long}" \
      "clusterAgent.${claim_rest} is at most 2147483647 milliseconds" \
      -f "${CHART}/ci/values-both.yaml" --set "clusterAgent.${claim_rest}=${too_long}"
  done
done

say "the cluster agent can write a repository's Secret and read none"
secrets_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml")"
role="$(awk '/^kind: Role$/,/^---$/' <<<"${secrets_render}")"
grep -qF 'verbs: ["create", "patch"]' <<<"${role}" \
  || fail "the cluster agent's Role does not grant create and patch on Secrets"
if grep -qE 'verbs: \[.*"(list|watch|delete)".*\]' <<<"$(grep -A3 'resources: \["secrets"\]' <<<"${role}")"; then
  fail "the cluster agent's Role lets it list, watch or delete Secrets"
fi
[ "$(grep -cF '"get"' <<<"$(grep -A3 'resources: \["secrets"\]' <<<"${role}")")" = "1" ] \
  || fail "the cluster agent's Role lets it get a Secret other than agent-secrets"
grep -qF 'kind: ValidatingAdmissionPolicyBinding' <<<"${secrets_render}" \
  || fail "no admission policy cuts the cluster agent's Secret writes down to the floor's own"
grep -qF 'request.userInfo.username == \"system:serviceaccount:default:floor-cluster-agent\"' <<<"${secrets_render}" \
  || fail "the admission policy does not name the cluster agent's service account"

[ "$(grep -cF "['app.kubernetes.io/managed-by'] == 'floor'" <<<"${secrets_render}")" = "2" ] \
  || fail "the admission policy does not ask for the floor's label on the Secret as it was and as it will be"
grep -qF "object.type == 'Opaque'" <<<"${secrets_render}" \
  || fail "the admission policy lets the cluster agent make a Secret that is not Opaque"
grep -qF "kubernetes.io/service-account.name" <<<"${secrets_render}" \
  || fail "the admission policy lets the cluster agent ask for a service account's token"

say "with clusterAgent.manageRepositorySecrets off, the Role is agent-secrets alone and no policy renders"
unmanaged_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set clusterAgent.manageRepositorySecrets=false)"
if grep -qE 'ValidatingAdmissionPolicy|verbs: \["create", "patch"\]' <<<"${unmanaged_render}"; then
  fail "manageRepositorySecrets=false still grants create and patch, or renders the policy"
fi
grep -qF 'value: "0"' <<<"$(grep -A1 FLOOR_REPOSITORY_SECRETS <<<"${unmanaged_render}")" \
  || fail "the cluster agent is not told that it does not manage repository Secrets"

say "the cluster agent keeps its own rest unless told one, and only it is told"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF FLOOR_CLAIM_; then
  fail "a FLOOR_CLAIM_ variable is set though no rest was given"
fi
idle_only_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set clusterAgent.claimIdleMs=2000)"
claim_variables="$(grep -cF FLOOR_CLAIM_ <<<"${idle_only_render}" || true)"
[ "${claim_variables}" -eq 1 ] \
  || fail "expected exactly 1 FLOOR_CLAIM_ variable with only claimIdleMs set, found ${claim_variables}"

say "the cluster agent rests as long as it was told, and no longer than it was allowed"
for key_variable_value in claimIdleMs:FLOOR_CLAIM_IDLE_MS:2000 claimMaxIdleMs:FLOOR_CLAIM_MAX_IDLE_MS:2147483647; do
  IFS=: read -r claim_key claim_variable claim_value <<<"${key_variable_value}"
  claim_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" \
    -s templates/cluster-agent-deployment.yaml --set "clusterAgent.${claim_key}=${claim_value}")" \
    || fail "helm refused clusterAgent.${claim_key}=${claim_value}"
  grep -A1 "name: ${claim_variable}\$" <<<"${claim_render}" | grep -qF "value: \"${claim_value}\"" \
    || fail "clusterAgent.${claim_key}=${claim_value} did not reach the cluster agent as ${claim_variable} \"${claim_value}\""
done

say "a ceiling under the rest is the install's call, and both reach the cluster agent"
ceiling_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" \
  --set clusterAgent.claimIdleMs=5000 --set clusterAgent.claimMaxIdleMs=2000)" \
  || fail "helm refused clusterAgent.claimMaxIdleMs=2000 under clusterAgent.claimIdleMs=5000"
ceiling_variables="$(grep -cF FLOOR_CLAIM_ <<<"${ceiling_render}" || true)"
[ "${ceiling_variables}" -eq 2 ] \
  || fail "expected exactly 2 FLOOR_CLAIM_ variables with both rests set, found ${ceiling_variables}"
grep -A1 "name: FLOOR_CLAIM_IDLE_MS\$" <<<"${ceiling_render}" | grep -qF 'value: "5000"' \
  || fail "claimIdleMs=5000 under a ceiling did not reach the cluster agent as FLOOR_CLAIM_IDLE_MS \"5000\""
grep -A1 "name: FLOOR_CLAIM_MAX_IDLE_MS\$" <<<"${ceiling_render}" | grep -qF 'value: "2000"' \
  || fail "claimMaxIdleMs=2000 under a rest of 5000 did not reach the cluster agent as FLOOR_CLAIM_MAX_IDLE_MS \"2000\""

say "a rest written as a number in a values file arrives in full"
rest_values="$(mktemp)"
printf 'clusterAgent:\n  claimIdleMs: 2000\n  claimMaxIdleMs: 1000000\n' >"${rest_values}"
rest_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -f "${rest_values}" \
  -s templates/cluster-agent-deployment.yaml)" \
  || { rm -f "${rest_values}"; fail "helm refused a values file with claimIdleMs: 2000 and claimMaxIdleMs: 1000000"; }
rm -f "${rest_values}"
grep -A1 "name: FLOOR_CLAIM_IDLE_MS\$" <<<"${rest_render}" | grep -qF 'value: "2000"' \
  || fail "claimIdleMs: 2000 in a values file did not reach the cluster agent as FLOOR_CLAIM_IDLE_MS \"2000\""
grep -A1 "name: FLOOR_CLAIM_MAX_IDLE_MS\$" <<<"${rest_render}" | grep -qF 'value: "1000000"' \
  || fail "claimMaxIdleMs: 1000000 in a values file did not reach the cluster agent as FLOOR_CLAIM_MAX_IDLE_MS \"1000000\""

whole_number_refusal="is a positive whole number of milliseconds"
for rest_case in \
  "claimIdleMs:0:${whole_number_refusal}" \
  "claimIdleMs:-5:${whole_number_refusal}" \
  "claimIdleMs:2.5:${whole_number_refusal}" \
  "claimMaxIdleMs:3000000000:is at most 2147483647 milliseconds"; do
  rest_key="${rest_case%%:*}"
  rest_tail="${rest_case#*:}"
  rest_number="${rest_tail%%:*}"
  rest_message="${rest_tail#*:}"
  rest_values="$(mktemp)"
  printf 'clusterAgent:\n  %s: %s\n' "${rest_key}" "${rest_number}" >"${rest_values}"
  assert_refusal "clusterAgent.${rest_key} of ${rest_number} in a values file" \
    "clusterAgent.${rest_key} ${rest_message}" \
    -f "${CHART}/ci/values-both.yaml" -f "${rest_values}"
  rm -f "${rest_values}"
done

say "a release with no cluster agent ignores the rests it was given"
unused_rest_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-api-only.yaml" \
  --set clusterAgent.claimIdleMs=abc --set clusterAgent.claimMaxIdleMs=0)" \
  || fail "a release with no cluster agent was refused over a rest it does not use"
if grep -qF "FLOOR_CLAIM_" <<<"${unused_rest_render}"; then
  fail "a release with no cluster agent named a FLOOR_CLAIM_ variable"
fi

say "a release with only the cluster agent is told its rests too"
agent_only_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-cluster-agent-only.yaml" \
  -s templates/cluster-agent-deployment.yaml --set clusterAgent.claimMaxIdleMs=2000)" \
  || fail "helm refused clusterAgent.claimMaxIdleMs=2000 on a release with only the cluster agent"
grep -A1 "name: FLOOR_CLAIM_MAX_IDLE_MS\$" <<<"${agent_only_render}" | grep -qF 'value: "2000"' \
  || fail "claimMaxIdleMs=2000 on a release with only the cluster agent did not reach it as FLOOR_CLAIM_MAX_IDLE_MS \"2000\""
assert_refusal "clusterAgent.claimIdleMs of 0 on a release with only the cluster agent" \
  "clusterAgent.claimIdleMs is a positive whole number of milliseconds" \
  -f "${CHART}/ci/values-cluster-agent-only.yaml" --set clusterAgent.claimIdleMs=0

say "the subsystem's release is named in agent-subsystem-versions, and no agent CLI version by default"
versions_template="templates/subsystem-versions.yaml"
versions_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true -s "${versions_template}")" \
  || fail "no ConfigMap names the subsystem's release"
grep -qF 'name: agent-subsystem-versions' <<<"${versions_render}" || fail "the ConfigMap is not agent-subsystem-versions"
grep -qF 'version: "0.24.1"' <<<"${versions_render}" || fail "agent-subsystem-versions does not name release 0.24.1"
if grep -qF -- '-cli:' <<<"${versions_render}"; then
  fail "agent-subsystem-versions names an agent CLI version though none was set"
fi

say "no agent-subsystem-versions where the chart installs no subsystem"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qE '^  name: agent-subsystem-versions$'; then
  fail "agent-subsystem-versions rendered with subsystem.enabled off"
fi

say "an agent CLI version reaches agent-subsystem-versions, and only the ones set"
for cli_version in claude:2.1.311 codex:0.142.5 gemini:0.62.0-preview.1 opencode:1.0.180 opencode:latest; do
  cli="${cli_version%%:*}"
  cli_render="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true \
    --set-string "subsystem.cli.${cli}=${cli_version#*:}" -s "${versions_template}")" \
    || fail "helm refused subsystem.cli.${cli}=${cli_version#*:}"
  grep -qF "${cli}-cli: \"${cli_version#*:}\"" <<<"${cli_render}" \
    || fail "subsystem.cli.${cli}=${cli_version#*:} did not reach agent-subsystem-versions"
  [ "$(grep -cF -- '-cli:' <<<"${cli_render}")" -eq 1 ] || fail "setting subsystem.cli.${cli} named another CLI too"
done

for refused_cli in claude:latest codex:0.142 'gemini:0.62.0;id' opencode:v1.0.180; do
  assert_refusal "subsystem.cli.${refused_cli%%:*} of ${refused_cli#*:}" \
    "subsystem.cli.${refused_cli%%:*} \"${refused_cli#*:}\" is not a version" \
    -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true --set-string "subsystem.cli.${refused_cli%%:*}=${refused_cli#*:}"
done
assert_refusal "subsystem.cli of a CLI the subsystem does not run" "subsystem.cli.cursor is not an agent CLI" \
  -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true --set-string subsystem.cli.cursor=1.0.0
assert_refusal "subsystem.cli on a release that does not read it" "subsystem.cli needs subsystem.version v0.24.0 or later" \
  -f "${CHART}/ci/values-both.yaml" --set subsystem.enabled=true --set subsystem.version=v0.23.0 --set-string subsystem.cli.claude=2.1.311

say "a published chart runs the image of its own app version"
packaged="$(mktemp -d)"
helm package "${CHART}" --version 9.9.9 --app-version 9.9.9 --destination "${packaged}" >/dev/null
helm template floor "${packaged}/floor-9.9.9.tgz" -f "${CHART}/ci/values-both.yaml" --set version="" \
  | grep -qF 'image: ghcr.io/re-cinq/floor:9.9.9' \
  || fail "a chart packaged with --app-version 9.9.9 did not run that image tag"
rm -rf "${packaged}"

say "agent pods reach the api of their own release, and are reached by nothing"
policy="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -s templates/agent-networkpolicy.yaml)"
grep -qF 'agents.re-cinq.com/component: job' <<<"${policy}" || fail "the policy does not select agent pods"
grep -qF 'ingress: []' <<<"${policy}" || fail "the policy lets something reach an agent pod"
grep -qF 'app.kubernetes.io/component: api' <<<"${policy}" || fail "the policy does not let an agent pod reach the api"
grep -qF '169.254.0.0/16' <<<"${policy}" || fail "the policy lets an agent pod reach the metadata endpoint"

say "agent pods reach the node's own DNS cache, where the cluster runs one"
grep -qF '169.254.20.10/32' <<<"${policy}" || fail "the policy does not let an agent pod reach NodeLocal DNSCache"

say "agent pods reach what the operator lists"
helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -s templates/agent-networkpolicy.yaml \
  --set 'agentNetworkPolicy.extraEgress[0].to[0].namespaceSelector.matchLabels.kubernetes\.io/metadata\.name=lore' \
  --set 'agentNetworkPolicy.extraEgress[0].ports[0].port=8443' \
  | grep -qF 'kubernetes.io/metadata.name: lore' \
  || fail "agentNetworkPolicy.extraEgress did not reach the policy"

say "a release with no api names no api in the policy"
if helm template floor "${CHART}" -f "${CHART}/ci/values-cluster-agent-only.yaml" -s templates/agent-networkpolicy.yaml \
     | grep -qF 'app.kubernetes.io/component: api'; then
  fail "the policy names an api this release does not run"
fi

say "no policy where no agent runs, nor when it is turned off"
for without in "-f ${CHART}/ci/values-api-only.yaml" "-f ${CHART}/ci/values-both.yaml --set agentNetworkPolicy.enabled=false"; do
  # shellcheck disable=SC2086
  if helm template floor "${CHART}" ${without} | grep -qF 'kind: NetworkPolicy'; then
    fail "a NetworkPolicy rendered with: ${without}"
  fi
done

say "no seed job by default"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF pipeline-seed; then
  fail "a seed job rendered though pipelines.existingConfigMap is empty"
fi

say "the seed job waits for the api, when given a ConfigMap"
helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" | grep -qF -- '--wait-ready' \
  || fail "the seed job is absent, or does not wait for the api"

say "no password/token/secret value in values.yaml defaults"
if grep -inE '^\s*(password|token|secret)\s*:\s*[^"'"'"' ]' "${CHART}/values.yaml" \
     | grep -viE '(password|token|secret)\s*:\s*("")?\s*$'; then
  fail "values.yaml sets a default value for a password/token/secret-looking key"
fi

say "scheduling: global.nodeSelector and tolerations reach every pod template"
scheduled="$(helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" --set subsystem.enabled=true \
  --set global.nodeSelector.pool=management \
  --set 'global.tolerations[0].key=pool' --set 'global.tolerations[0].operator=Exists')"
pod_templates="$(grep -cE '^kind: (Deployment|Job)$' <<<"${scheduled}")"
selectors="$(grep -cE '^ +pool: management$' <<<"${scheduled}")"
tolerations="$(grep -cE '^ +- key: pool$' <<<"${scheduled}")"
[ "${pod_templates}" -ge 5 ] || fail "expected api, cluster agent, controller and both Jobs, found ${pod_templates} pod templates"
[ "${selectors}" -eq "${pod_templates}" ] || fail "${selectors} of ${pod_templates} pod templates carry global.nodeSelector"
[ "${tolerations}" -eq "${pod_templates}" ] || fail "${tolerations} of ${pod_templates} pod templates carry global.tolerations"

say "scheduling: a component's own nodeSelector wins over global"
own="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -s templates/api-deployment.yaml \
  --set global.nodeSelector.pool=management --set api.nodeSelector.pool=edge)"
grep -qF 'pool: edge' <<<"${own}" || fail "api.nodeSelector did not reach the api"
if grep -qF 'pool: management' <<<"${own}"; then fail "global.nodeSelector overrode api.nodeSelector"; fi

say "scheduling: nothing is rendered when nothing is set"
if helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" --set subsystem.enabled=true | grep -qE 'nodeSelector|tolerations'; then
  fail "a scheduling rule rendered though none was given"
fi

say "resources: api, cluster agent and both Jobs carry requests and limits"
for template in api-deployment cluster-agent-deployment migration-job pipeline-seed-job; do
  rendered="$(helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" -s "templates/${template}.yaml")"
  grep -qF 'requests:' <<<"${rendered}" && grep -qF 'limits:' <<<"${rendered}" || fail "${template} has no resource requests and limits"
done
helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -s templates/api-deployment.yaml \
  --set api.resources.limits.memory=3Gi | grep -qF 'memory: 3Gi' || fail "api.resources did not reach the api"

say "service accounts: api and Jobs mount no token, the cluster agent keeps its own"
for template_account in api-deployment:floor-api migration-job:floor-hooks pipeline-seed-job:floor-hooks; do
  template="${template_account%%:*}"
  account="${template_account##*:}"
  helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" -s "templates/${template}.yaml" \
    | grep -qF "serviceAccountName: ${account}" || fail "${template} does not run as ${account}"
done
for account_template in api-serviceaccount hooks-serviceaccount; do
  helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" -s "templates/${account_template}.yaml" \
    | grep -qF 'automountServiceAccountToken: false' || fail "${account_template} mounts a token"
done
helm template floor "${CHART}" -f "${CHART}/ci/values-seeded.yaml" -s templates/cluster-agent-deployment.yaml \
  | grep -qF 'serviceAccountName: floor-cluster-agent' || fail "the cluster agent lost its ServiceAccount"
if helm template floor "${CHART}" -f "${CHART}/ci/values-cluster-agent-only.yaml" | grep -qE '^  name: floor-api$'; then
  fail "an api ServiceAccount rendered with no api"
fi

say "disruption budget: only for an api with more than one replica"
helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set api.replicas=2 \
  | grep -qF 'kind: PodDisruptionBudget' || fail "no PodDisruptionBudget for two api replicas"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" --set api.replicas=1 | grep -qF 'kind: PodDisruptionBudget'; then
  fail "a PodDisruptionBudget rendered for a single api replica"
fi

say "network policy for the floor's own pods: off by default"
if helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" | grep -qF -- '-api-ingress'; then
  fail "the api ingress policy rendered by default"
fi

say "network policy for the floor's own pods: the cluster agent, agent pods and listed namespaces reach the api"
ingress="$(helm template floor "${CHART}" -f "${CHART}/ci/values-both.yaml" -s templates/api-networkpolicy.yaml \
  --set apiNetworkPolicy.enabled=true \
  --set 'apiNetworkPolicy.allowedNamespaces[0]=lore' --set 'apiNetworkPolicy.allowedNamespaces[1]=traefik')"
grep -qF 'app.kubernetes.io/component: api' <<<"${ingress}" || fail "the api policy does not select the api"
grep -qF 'app.kubernetes.io/component: cluster-agent' <<<"${ingress}" || fail "the api policy does not admit the cluster agent"
grep -qF 'agents.re-cinq.com/component: job' <<<"${ingress}" || fail "the api policy does not admit agent pods"
grep -qF 'kubernetes.io/metadata.name: lore' <<<"${ingress}" || fail "the api policy does not admit a listed namespace"
grep -qF 'kubernetes.io/metadata.name: traefik' <<<"${ingress}" || fail "the api policy does not admit the second listed namespace"
grep -qF 'port: 8080' <<<"${ingress}" || fail "the api policy does not name the api port"

say "the api policy cannot lock the Jobs out of the api"
grep -qF 'app.kubernetes.io/component: pipeline-seed' <<<"${ingress}" || fail "the api policy does not admit the seed Job"

say "no password in any rendered ConfigMap"
for scenario in both api-only cluster-agent-only seeded; do
  rendered="$(helm template floor "${CHART}" -f "${CHART}/ci/values-${scenario}.yaml" --set subsystem.enabled=true)"
  configmaps="$(awk '/^kind: ConfigMap$/{found=1} /^---/{found=0} found' <<<"${rendered}")"
  if [ -n "${configmaps}" ] && grep -qiE 'password|secret' <<<"${configmaps}"; then
    fail "a rendered ConfigMap (${scenario}) names a password or secret"
  fi
done

for acceptance in scripts/*.acceptance.test.sh; do
  [ -e "${acceptance}" ] || continue
  say "acceptance: ${acceptance}"
  bash "${acceptance}"
done

say "all checks passed"
