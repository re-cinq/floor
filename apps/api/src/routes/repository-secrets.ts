// A repository's own Secret, changed through the floor (docs/api_sketch.md, "Repository secrets"): a service names a key and a value, the floor seals the value for each cluster agent and queues it, and the agent makes the change in its cluster. The floor answers the keys it has set and never a value, and the agent never reads a Secret. The three routes under /clusters are the agent's half.
import type { Request, ResponseToolkit, Server } from "@hapi/hapi";
import { canonicalRepo, type ClusterRegistry, type ClusterSecretState, type SecretChange } from "@floor/store";
import type { RepositorySecretChange, RepositorySecretOnCluster, RepositorySecretOp, RepositorySecretQueued, RepositorySecretView } from "@re-cinq/floor-contracts";
import { CLUSTERS_TOO, type Credentials } from "../auth.js";
import type { Deps } from "../deps.js";
import { HTTP_NO_CONTENT } from "../http-status.js";
import { parseBody } from "../parse.js";
import { badRequest, conflict, forbidden, notFound } from "../problem.js";
import { repositorySecretName } from "../repository-secret.js";
import { SECRET_KEY_PATTERN, repositorySecretReportSchema, repositorySecretSettlementSchema, setRepositorySecretSchema } from "../schemas.js";
import { isSealingKey, sealFor } from "../sealing.js";
import { isSerialId } from "./own-visit.js";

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
    ready: cluster.live && state.observedAt !== null,
    keys: state.keys,
    observedAt: state.observedAt ? state.observedAt.toISOString() : null,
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

// A set goes to every cluster that can take one now, and the answer names the rest. A delete carries no value, so it goes to every registered cluster the floor has a record of, live or not: a key someone removed must not stay readable on the cluster that happened to be away. For the same reason a cluster that cannot take a new value is told to remove the key.
async function queue(deps: Deps, toolkit: ResponseToolkit, asked: AskedChange) {
  const secret = repositorySecretName(asked.repo);
  const known = await knownClusters(deps, secret);
  const targets = known.filter((cluster) => asked.action === "delete" || cluster.sealingKey !== null);
  const skipped = known.filter((cluster) => !targets.includes(cluster));

  if (asked.action === "set" && targets.length === 0) return conflict(toolkit, "no live cluster has reported a sealing key, so none can take a secret");
  // Every skipped cluster, not only one on record as holding the key: a set it was sent and never settled may have been written all the same, and removing a key that is not there costs nothing.
  const removals = skipped.map((cluster) => changeFor(cluster, secret, { repo: asked.repo, key: asked.key, action: "delete" }));
  const queued = await deps.repositorySecrets.queue([...targets.map((target) => changeFor(target, secret, asked)), ...removals]);
  const body: RepositorySecretQueued = { secret, changes: queued.slice(0, targets.length), skipped: skipped.map((cluster) => cluster.clusterId) };

  return toolkit.response(body).code(HTTP_ACCEPTED);
}

interface KnownCluster {
  clusterId: string;
  /** Null unless the cluster is live and its agent reported one. */
  sealingKey: string | null;
}

// A registered cluster with a sealing key on record or a key of this Secret, by id.
async function knownClusters(deps: Deps, secret: string): Promise<KnownCluster[]> {
  const [keys, states, clusters] = await Promise.all([deps.repositorySecrets.sealingKeys(), deps.repositorySecrets.states(secret), deps.clusters.list()]);
  const live = new Set(clusters.filter((cluster) => cluster.live).map((cluster) => cluster.id));
  const registered = new Set(clusters.map((cluster) => cluster.id));
  const sealingKeyOf = new Map(keys.map(({ clusterId, sealingKey }) => [clusterId, sealingKey]));

  return states.filter((state) => registered.has(state.clusterId)).map(({ clusterId }) => ({ clusterId, sealingKey: live.has(clusterId) ? (sealingKeyOf.get(clusterId) ?? null) : null }));
}

function changeFor({ clusterId, sealingKey }: KnownCluster, secret: string, { repo, key, action, value }: AskedChange): SecretChange {
  return { clusterId, secret, repo, key, action, sealed: value === undefined || sealingKey === null ? null : sealFor(sealingKey, value, { clusterId, secret, key }) };
}

async function report(deps: Deps, request: Request, toolkit: ResponseToolkit) {
  const clusterId = request.params.id as string;
  const refusal = refusalForOwnCluster(request, clusterId);
  const parsed = parseBody(repositorySecretReportSchema, request.payload);

  if (refusal) return forbidden(toolkit, refusal);
  if (!parsed.success) return badRequest(toolkit, "invalid report", parsed.errors);
  if (!isSealingKey(parsed.value.sealingKey)) return badRequest(toolkit, "sealingKey is not a raw X25519 public key in base64");
  await deps.repositorySecrets.observe(clusterId, parsed.value.sealingKey);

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

  if (refusal) return forbidden(toolkit, refusal);
  if (!isSerialId(changeId)) return notFound(toolkit, `nothing is at ${request.path}`);
  const parsed = parseBody(repositorySecretSettlementSchema, request.payload);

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
