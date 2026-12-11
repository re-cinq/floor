{{/*
Chart-wide name and label helpers.
*/}}

{{- define "floor.name" -}}
{{- .Chart.Name -}}
{{- end -}}

{{- define "floor.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "floor.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{ include "floor.selectorLabels" . }}
{{- end -}}

{{- define "floor.selectorLabels" -}}
app.kubernetes.io/name: {{ include "floor.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "floor.api.fullname" -}}
{{ include "floor.fullname" . }}-api
{{- end -}}

{{- define "floor.clusterAgent.fullname" -}}
{{ include "floor.fullname" . }}-cluster-agent
{{- end -}}

{{- define "floor.api.selectorLabels" -}}
{{ include "floor.selectorLabels" . }}
app.kubernetes.io/component: api
{{- end -}}

{{- define "floor.clusterAgent.selectorLabels" -}}
{{ include "floor.selectorLabels" . }}
app.kubernetes.io/component: cluster-agent
{{- end -}}

{{/*
The one image both apps ship from, tagged by the one shared `version`. A published chart carries
the release's version as its appVersion, so an install of one names no tag; a checkout carries
none and must.
*/}}
{{- define "floor.imageTag" -}}
{{ .Values.version | default .Chart.AppVersion }}
{{- end -}}

{{- define "floor.image" -}}
{{ .Values.image.repository }}:{{ include "floor.imageTag" . }}
{{- end -}}

{{- define "floor.imagePullSecrets" -}}
{{- if .Values.imagePullSecrets }}
imagePullSecrets:
{{- range .Values.imagePullSecrets }}
  - name: {{ .name }}
{{- end }}
{{- end }}
{{- end -}}

{{/*
Postgres: either the caller's own Secret, or the one this chart builds from
postgres.host/port/database/user/password (see templates/postgres-secret.yaml).
*/}}
{{- define "floor.postgres.secretName" -}}
{{- if .Values.postgres.existingSecret -}}
{{ .Values.postgres.existingSecret }}
{{- else -}}
{{ include "floor.fullname" . }}-postgres
{{- end -}}
{{- end -}}

{{- define "floor.postgres.secretKey" -}}
{{- if .Values.postgres.existingSecret -}}
{{ .Values.postgres.secretKey }}
{{- else -}}
connectionString
{{- end -}}
{{- end -}}

{{/*
Where the cluster agent reaches the floor API: its own value, or (when the chart also runs the
api) that Deployment's in-cluster Service address. floor.checks guarantees one of the two holds.
*/}}
{{- define "floor.clusterAgent.floorUrl" -}}
{{- if .Values.clusterAgent.floorUrl -}}
{{ .Values.clusterAgent.floorUrl }}
{{- else -}}
{{ include "floor.api.url" . }}
{{- end -}}
{{- end -}}

{{/* The api Service's in-cluster address. */}}
{{- define "floor.api.url" -}}
http://{{ include "floor.api.fullname" . }}.{{ .Release.Namespace }}.svc.cluster.local:8080
{{- end -}}

{{/* Where the api asks for a git credential, when it was told anywhere at all. The floor mints nothing itself: the provider is a service outside this chart. */}}
{{- define "floor.api.gitCredentialUrl" -}}
{{- if .Values.api.gitCredentialUrl -}}
{{ .Values.api.gitCredentialUrl }}
{{- end -}}
{{- end }}

{{/*
The namespace the cluster agent creates Agents in, where the subsystem's
controller runs: clusterAgent.agentsNamespace, or this release's.
*/}}
{{- define "floor.agentsNamespace" -}}
{{- default .Release.Namespace .Values.clusterAgent.agentsNamespace -}}
{{- end -}}

{{/*
The namespace the ai-agent-subsystem publishes its agent-subsystem-versions ConfigMap in:
clusterAgent.subsystemNamespace, or the agents namespace.
*/}}
{{- define "floor.subsystemNamespace" -}}
{{- default (include "floor.agentsNamespace" .) .Values.clusterAgent.subsystemNamespace -}}
{{- end -}}

{{/*
Where a pod may run: the component's own nodeSelector / tolerations when it sets any, else the
chart-wide global.nodeSelector / global.tolerations. Call with
(dict "own" <the component's values> "root" .) and indent the result under the pod spec.
*/}}
{{- define "floor.scheduling" -}}
{{- $global := .root.Values.global | default dict -}}
{{- with (.own.nodeSelector | default $global.nodeSelector) }}
nodeSelector:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- with (.own.tolerations | default $global.tolerations) }}
tolerations:
  {{- toYaml . | nindent 2 }}
{{- end }}
{{- end -}}

{{/*
ServiceAccounts of the pods that never call the Kubernetes API. The api has its own; the two hook
Jobs share one that is itself a hook, because the migration Job runs before the release's
resources exist.
*/}}
{{- define "floor.api.serviceAccountName" -}}
{{ include "floor.fullname" . }}-api
{{- end -}}

{{- define "floor.hooks.serviceAccountName" -}}
{{ include "floor.fullname" . }}-hooks
{{- end -}}

{{/*
A value's text. Helm reads a number in a values file as a float and prints 1000000 as 1e+06, so a
whole float is written out in full.
*/}}
{{- define "floor.text" -}}
{{- if and (kindIs "float64" .) (eq . (floor .)) -}}
{{- printf "%.0f" . -}}
{{- else -}}
{{- toString . -}}
{{- end -}}
{{- end -}}
