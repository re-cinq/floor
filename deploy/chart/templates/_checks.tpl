{{/*
Install-time refusals. Included once, from templates/checks.yaml, so they run on every
lint/template/install/upgrade regardless of which components are enabled.
*/}}
{{- define "floor.checks" -}}

{{- if not (include "floor.imageTag" .) -}}
{{ fail "version is required: the image tag both apps run. A chart published by a release carries it; one from a checkout does not" }}
{{- end -}}

{{- if and .Values.api.enabled (not .Values.postgres.existingSecret) -}}
{{- if or (not .Values.postgres.host) (not .Values.postgres.database) (not .Values.postgres.user) (not .Values.postgres.password) -}}
{{ fail "postgres: set postgres.existingSecret (and postgres.secretKey), or all of postgres.host, postgres.database, postgres.user and postgres.password" }}
{{- end -}}
{{- end -}}

{{- if and .Values.api.enabled (not .Values.api.baseUrl) -}}
{{ fail "api.baseUrl is required when api.enabled is true" }}
{{- end -}}

{{- if and .Values.clusterAgent.enabled (not .Values.api.enabled) (not .Values.clusterAgent.floorUrl) -}}
{{ fail "clusterAgent.floorUrl is required when clusterAgent.enabled is true and api.enabled is false" }}
{{- end -}}

{{- if and (or .Values.api.enabled .Values.clusterAgent.enabled) (not .Values.api.existingSecret) (not (and .Values.clusterAgent.enabled (not .Values.api.enabled) .Values.clusterAgent.existingSecret)) -}}
{{ fail "api.existingSecret is required when api.enabled or clusterAgent.enabled is true (a cluster agent without an api may set clusterAgent.existingSecret instead)" }}
{{- end -}}

{{- if and .Values.clusterAgent.enabled .Values.clusterAgent.existingSecret (not .Values.clusterAgent.tokenKey) -}}
{{ fail "clusterAgent.tokenKey is required when clusterAgent.existingSecret is set: it names the key that holds the cluster token" }}
{{- end -}}

{{/* Node's timer treats a delay over 2147483647 ms as 1 ms. The digit count comes first because int64 reads a string it cannot hold as 0. */}}
{{- range $key := list "claimIdleMs" "claimMaxIdleMs" -}}
{{- $milliseconds := include "floor.text" (index $.Values.clusterAgent $key) -}}
{{- if and $.Values.clusterAgent.enabled $milliseconds -}}
{{- if not (regexMatch "^[1-9][0-9]*$" $milliseconds) -}}
{{ fail (printf "clusterAgent.%s is a positive whole number of milliseconds" $key) }}
{{- else if or (gt (len $milliseconds) 10) (gt (int64 $milliseconds) 2147483647) -}}
{{ fail (printf "clusterAgent.%s is at most 2147483647 milliseconds" $key) }}
{{- end -}}
{{- end -}}
{{- end -}}

{{- if .Values.subsystem.enabled -}}
{{- if not (has .Values.subsystem.version .Values.subsystem.supportedVersions) -}}
{{ fail (printf "subsystem.version %q is not supported; supported versions: %s" .Values.subsystem.version (join ", " .Values.subsystem.supportedVersions)) }}
{{- end -}}
{{- range $cli, $value := .Values.subsystem.cli -}}
{{- if $value -}}
{{- $version := toString $value -}}
{{- if not (has $cli (list "claude" "codex" "gemini" "opencode")) -}}
{{ fail (printf "subsystem.cli.%s is not an agent CLI; the subsystem runs claude, codex, gemini and opencode" $cli) }}
{{- end -}}
{{- if not (or (regexMatch "^[0-9]+\\.[0-9]+\\.[0-9]+(-[0-9A-Za-z.]+)?$" $version) (and (eq $cli "opencode") (eq $version "latest"))) -}}
{{ fail (printf "subsystem.cli.%s %q is not a version: write x.y.z, or latest for opencode" $cli $version) }}
{{- end -}}
{{- if semverCompare "<0.24.0" $.Values.subsystem.version -}}
{{ fail (printf "subsystem.cli needs subsystem.version v0.24.0 or later; %s installs its own CLI versions" $.Values.subsystem.version) }}
{{- end -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{- end -}}
