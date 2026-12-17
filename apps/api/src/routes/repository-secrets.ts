// A repository's own Secret, changed through the floor (docs/api_sketch.md, "Repository secrets"): a service names a key and a value, the floor seals the value for each cluster agent and queues it, and the agent makes the change in its cluster. The floor answers keys and never a value. The three routes under /clusters are the agent's half.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { canonicalRepo, type ClusterRegistry, type ClusterSecretState, type SecretChange } from "@floor/store";
import type { RepositorySecretChange, RepositorySecretOnCluster, RepositorySecretOp, RepositorySecretQueued, RepositorySecretView } from "@re-cinq/floor-contracts";
import { CLUSTERS_TOO, type Credentials } from "../auth.js";
import type { Deps } from "../deps.js";
import { HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, forbidden, notFound } from "../problem.js";
import { REPOSITORY_SECRET_PREFIX, repositorySecretName } from "../repository-secret.js";
import { SECRET_KEY_PATTERN, repositorySecretReportSchema, repositorySecretSettlementSchema, setRepositorySecretSchema } from "../schemas.js";
import { isSealingKey, sealFor } from "../sealing.js";

const HTTP_ACCEPTED = 202;

type ClusterListRow = Awaited<ReturnType<ClusterRegistry["list"]>>[number];

export function registerRepositorySecretRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/repository-secrets", handler: (request, toolkit) => view(deps, request, toolkit) });
  server.route({ method: "PUT", path: "/repository-secrets/keys/{key}", handler: (request, toolkit) => setKey(deps, request, toolkit) });
  server.route({ method: "DELETE", path: "/repository-secrets/keys/{key}", handler: (request, toolkit) => deleteKey(deps, request, toolkit) });
  server.route({ method: "PUT", path: "/clusters/{id}/repository-secrets", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => report(deps, request, toolkit) });
  server.route({ method: "GET", path: "/clusters/{id}/repository-secret-changes", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => changes(deps, request, toolkit) });
  server.route({ method: "POST", path: "/clusters/{id}/repository-secret-changes/{changeId}/settled", options: { auth: CLUSTERS_TOO }, handler: (request, toolkit) => settle(deps, request, toolkit) });
}

async function view(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const repo = repoOf(request.query.repo);

  if (!repo) return badRequest(toolkit, "name the repository: ?repo=host/owner/name");
  const secret = repositorySecretName(repo);
  const body: RepositorySecretView = { repo, secret, clusters: await clustersHolding(deps, secret) };

  return body;
}

async function clustersHolding(deps: Deps, secret: string): Promise<RepositorySecretOnCluster[]> {
  const [states, clusters] = await Promise.all([deps.repositorySecrets.states(secret), deps.clusters.list()]);
  const known = new Map(clusters.map((cluster) => [cluster.id, cluster]));

  return states.filter((state) => known.has(state.clusterId)).map((state) => onCluster(state, known.get(state.clusterId) as ClusterListRow));
}

function onCluster(state: ClusterSecretState, cluster: ClusterListRow): RepositorySecretOnCluster {
  return {
    clusterId: state.clusterId,
    live: cluster.live,
    ready: cluster.live,
    exists: state.held !== null,
    managed: state.held?.managed ?? true,
    keys: state.held?.keys ?? [],
    observedAt: state.observedAt.toISOString(),
    pending: state.pending.map(({ createdAt, ...change }) => ({ ...change, createdAt: createdAt.toISOString() })),
    failed: state.failed.map(({ settledAt, ...change }) => ({ ...change, settledAt: settledAt.toISOString() })),
  };
}

async function setKey(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const key = request.params.key as string;
  const parsed = parseBody(setRepositorySecretSchema, request.payload);

  if (!SECRET_KEY_PATTERN.test(key)) return badRequest(toolkit, "a key takes letters, digits, '-', '_' and '.', up to 253 characters");
  if (!parsed.success) return badRequest(toolkit, "invalid secret", parsed.errors);

  return queue(deps, toolkit, { repo: canonicalRepo(parsed.value.repo), key, action: "set", value: parsed.value.value });
}

async function deleteKey(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const key = request.params.key as string;
  const repo = repoOf(request.query.repo);

  if (!SECRET_KEY_PATTERN.test(key)) return badRequest(toolkit, "a key takes letters, digits, '-', '_' and '.', up to 253 characters");
  if (!repo) return badRequest(toolkit, "name the repository: ?repo=host/owner/name");

  return queue(deps, toolkit, { repo, key, action: "delete" });
}

interface AskedChange {
  repo: string;
  key: string;
  action: RepositorySecretOp;
  value?: string;
}

// Every ready cluster gets the change or none does: a Secret one cluster holds from elsewhere is a reason to change it there, not to make the clusters differ.
async function queue(deps: Deps, toolkit: ResponseToolkit, asked: AskedChange) {
  const secret = repositorySecretName(asked.repo);
  const targets = await readyClusters(deps, secret);
  const foreign = targets.find((target) => target.held && !target.held.managed);

  if (targets.length === 0) return conflict(toolkit, "no live cluster has reported a sealing key, so none can take a secret");
  if (foreign) return conflict(toolkit, `cluster "${foreign.clusterId}" holds ${secret}, which was made outside the floor: change it where it was made`);
  const queued = await deps.repositorySecrets.queue(targets.map((target) => changeFor(target, secret, asked)));
  const body: RepositorySecretQueued = { secret, changes: queued };

  return toolkit.response(body).code(HTTP_ACCEPTED);
}

interface ReadyCluster {
  clusterId: string;
  sealingKey: string;
  held: ClusterSecretState["held"];
}

async function readyClusters(deps: Deps, secret: string): Promise<ReadyCluster[]> {
  const [keys, states, clusters] = await Promise.all([deps.repositorySecrets.sealingKeys(), deps.repositorySecrets.states(secret), deps.clusters.list()]);
  const live = new Set(clusters.filter((cluster) => cluster.live).map((cluster) => cluster.id));
  const held = new Map(states.map((state) => [state.clusterId, state.held]));

  return keys.filter(({ clusterId }) => live.has(clusterId)).map(({ clusterId, sealingKey }) => ({ clusterId, sealingKey, held: held.get(clusterId) ?? null }));
}

function changeFor({ clusterId, sealingKey }: ReadyCluster, secret: string, { repo, key, action, value }: AskedChange): SecretChange {
  return { clusterId, secret, repo, key, action, sealed: value === undefined ? null : sealFor(sealingKey, value, { clusterId, secret, key }) };
}

async function report(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const clusterId = request.params.id as string;
  const refusal = refusalForOwnCluster(request, clusterId);
  const parsed = parseBody(repositorySecretReportSchema, request.payload);

  if (refusal) return forbidden(toolkit, refusal);
  if (!parsed.success) return badRequest(toolkit, "invalid report", parsed.errors);
  if (!isSealingKey(parsed.value.sealingKey)) return badRequest(toolkit, "sealingKey is not a raw X25519 public key in base64");
  // Only a repository's Secret is the floor's to know of: the keys of any other Secret in the namespace stay in the cluster.
  const { sealingKey, secrets } = parsed.value;

  await deps.repositorySecrets.observe(clusterId, { sealingKey, secrets: secrets.filter((secret) => secret.name.startsWith(REPOSITORY_SECRET_PREFIX)) });

  return toolkit.response().code(HTTP_NO_CONTENT);
}

async function changes(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const clusterId = request.params.id as string;
  const refusal = refusalForOwnCluster(request, clusterId);

  if (refusal) return forbidden(toolkit, refusal);
  const pending = await deps.repositorySecrets.pending(clusterId);
  const body: RepositorySecretChange[] = pending.map(({ id, secret, repo, key, action, sealed }) => ({ id, secret, repo, key, action, sealed }));

  return body;
}

async function settle(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const clusterId = request.params.id as string;
  const changeId = request.params.changeId as string;
  const refusal = refusalForOwnCluster(request, clusterId);
  const parsed = parseBody(repositorySecretSettlementSchema, request.payload);

  if (refusal) return forbidden(toolkit, refusal);
  if (!parsed.success) return badRequest(toolkit, "invalid settlement", parsed.errors);
  if (!(await deps.repositorySecrets.settle(clusterId, changeId, parsed.value.error))) return notFound(toolkit, `cluster "${clusterId}" has no unsettled change "${changeId}"`);

  return toolkit.response().code(HTTP_NO_CONTENT);
}

function refusalForOwnCluster(request: Request, clusterId: string): string | null {
  const credentials = request.auth.credentials as Credentials;

  return credentials.kind === "cluster" && credentials.clusterId !== clusterId ? "a cluster token may only reach its own cluster's secrets" : null;
}

function repoOf(asked: unknown): string | null {
  return typeof asked === "string" && asked.length > 0 ? canonicalRepo(asked) : null;
}
