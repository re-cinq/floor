// A floor, as a service reaches it. The namespaces are the floor's own route files, one for one.
import type { RepositorySecretChange, RepositorySecretQueued, RepositorySecretReport, RepositorySecretView } from "@re-cinq/floor-contracts";
import type { AgentDefinitionBody, AgentPresence, AgentRecipes, ClusterHolding, ClusterRegistration, ClusterVersions, ClusterView, LineBody, MigrationBody, PutResult, ScheduleBody, StationBody, DefinitionRowView, FloorEventView, WorkerClaimView } from "@re-cinq/floor-contracts";
import { blobsApi, conversationApi, type BlobsApi, type ConversationApi } from "./blobs.js";
import { definitionApi, type DefinitionApi } from "./definitions.js";
import { eventsApi, type EventsApi } from "./events.js";
import { costsApi, runsApi, type CostsRowsApi, type RunsApi, type StartRun, type StartedRun } from "./runs.js";
import { asked, done, reach, type Reachable } from "./send.js";
import { stationRunsApi, type StationRunsApi } from "./station-runs.js";
import type { SocketFn } from "./live.js";
import type { ServiceToken } from "./tokens.js";

const HTTP_NOT_FOUND = 404;

export interface FloorAccess {
  url: string;
  token: ServiceToken;
  /** The seam a test injects for HTTP. */
  fetchFn?: typeof fetch;
  /** The seam a test injects for the live socket. */
  socketFn?: SocketFn;
  timeoutMs?: number;
}

export interface LinesApi extends DefinitionApi<LineBody> {
  /** Answers the run already open on this subject, joined, rather than opening a second one. */
  start(lineId: string, starting: StartRun): Promise<StartedRun>;
  /** The versions one repository holds of lines. A start for that repository runs its version when it has one, the floor-wide one otherwise. */
  forRepo(repo: string): RepoLinesApi;
}

/** A repository's own versions of lines; the line must already have a floor-wide version. A row it answers carries the id `<line>@<repository>`. */
export type RepoLinesApi = Pick<DefinitionApi<LineBody>, "get" | "versions" | "put" | "archive">;

export interface AgentDefinitionsApi extends DefinitionApi<AgentDefinitionBody> {
  /** Every agent definition's presence on the clusters, by id. */
  presence(): Promise<Record<string, AgentPresence>>;
  /** What each cluster read back out of its kube for this agent definition. */
  clusters(id: string): Promise<ClusterHolding<AgentDefinitionBody>[]>;
  /** Null when nothing of that id is there. */
  recipes(id: string): Promise<AgentRecipes<AgentDefinitionBody> | null>;
}

export interface ClustersApi {
  /** Registers this cluster, or tells the floor it is still there, with what it runs. */
  register(id: string, registration: ClusterRegistration): Promise<void>;
  /** Creates a cluster before its agent ever connects; the token is answered once. A 409 when the id exists. */
  create(id: string, tags: string[]): Promise<{ token: string }>;
  /** Every cluster, offline and never seen ones too. */
  list(): Promise<ClusterView[]>;
  /** Takes the cluster out of rotation: it still registers, and its claims answer nothing. A 404 for an unknown id. */
  pause(id: string): Promise<void>;
  /** Puts the cluster back in rotation. A 404 for an unknown id. */
  resume(id: string): Promise<void>;
  /** Removes the cluster with what it holds; its tokens stop working. A 404 for an unknown id. */
  remove(id: string): Promise<void>;
  /** A new token for the cluster, answered once; the old one works until the new one is first used, unless revokePrevious. A 404 for an unknown id. */
  issueToken(id: string, options?: { revokePrevious?: boolean }): Promise<{ token: string }>;
}

/** A repository's own Secret in the agents' namespace: its keys on every cluster, never a value. The last three are the cluster agent's half. */
export interface RepositorySecretsApi {
  /** The Secret the floor names for the repository (`host/owner/name`), on every cluster that has reported. */
  get(repo: string): Promise<RepositorySecretView>;
  /** Queues the value for every ready cluster, sealed for each, and names the clusters it skipped, which are told to remove the key. A 409 when no cluster can take it. */
  setKey(repo: string, key: string, value: string): Promise<RepositorySecretQueued>;
  /** Queues the key's removal on every cluster the floor has a record of, live or not. */
  deleteKey(repo: string, key: string): Promise<RepositorySecretQueued>;
  report(clusterId: string, report: RepositorySecretReport): Promise<void>;
  changes(clusterId: string): Promise<RepositorySecretChange[]>;
  /** The change was made when `error` is left out. */
  settle(clusterId: string, changeId: string, error?: string): Promise<void>;
}

export interface SchedulesApi extends DefinitionApi<ScheduleBody> {
  /** Posts this schedule's event now, without waiting for its cron. */
  trigger(id: string): Promise<FloorEventView | null>;
}

export interface MigrationsApi {
  list(): Promise<DefinitionRowView<MigrationBody>[]>;
  get(name: string): Promise<DefinitionRowView<MigrationBody> | null>;
  /** Refused with a 409 when that name already ran with different content. */
  put(name: string, sha256: string): Promise<PutResult>;
}

export interface Version {
  sha: string;
  schemaVersion: number;
  /** Every replica serves; only the one holding the floor's lease runs its loop. */
  runsLoop: boolean;
  /** The clusters seen within the last few minutes, with the cluster agent's build and the agent subsystem each last reported. */
  clusters: ClusterVersions[];
}

export interface HealthApi {
  live(): Promise<boolean>;
  ready(): Promise<boolean>;
  version(): Promise<Version>;
}

export interface FloorClient {
  readonly health: HealthApi;
  readonly lines: LinesApi;
  readonly stations: DefinitionApi<StationBody>;
  readonly agentDefinitions: AgentDefinitionsApi;
  readonly clusters: ClustersApi;
  readonly repositorySecrets: RepositorySecretsApi;
  readonly schedules: SchedulesApi;
  readonly migrations: MigrationsApi;
  readonly runs: RunsApi;
  readonly stationRuns: StationRunsApi;
  readonly events: EventsApi;
  readonly blobs: BlobsApi;
  readonly conversations: ConversationApi;
  readonly costs: CostsRowsApi;
  readonly workers: { list(): Promise<WorkerClaimView[]> };
}

export function createFloorClient(access: FloorAccess): FloorClient {
  const floor: Reachable & { socketFn?: SocketFn } = { ...reach(access.url, access.token, { fetchFn: access.fetchFn, timeoutMs: access.timeoutMs }), socketFn: access.socketFn };

  return {
    health: healthApi(floor),
    lines: { ...definitionApi<LineBody>(floor, "assembly-lines"), start: (lineId, starting) => startRun(floor, lineId, starting), forRepo: (repo) => repoLinesApi(floor, repo) },
    stations: definitionApi<StationBody>(floor, "stations"),
    agentDefinitions: agentDefinitionsApi(floor),
    clusters: clustersApi(floor),
    repositorySecrets: repositorySecretsApi(floor),
    schedules: { ...definitionApi<ScheduleBody>(floor, "schedules"), trigger: (id) => asked<FloorEventView>(floor, { method: "POST", path: `/schedules/${id}/trigger` }, [HTTP_NOT_FOUND]) },
    migrations: migrationsApi(floor),
    runs: runsApi(floor),
    stationRuns: stationRunsApi(floor),
    events: eventsApi(floor),
    blobs: blobsApi(floor),
    conversations: conversationApi(floor),
    costs: costsApi(floor),
    workers: { list: async () => (await asked<WorkerClaimView[]>(floor, { method: "GET", path: "/workers" }))! },
  };
}

function repoLinesApi(floor: Reachable, repo: string): RepoLinesApi {
  const pathOf = (lineId: string): string => `/assembly-lines/${lineId}/repos/${encodeURIComponent(repo)}`;

  return {
    get: (lineId) => asked<DefinitionRowView<LineBody>>(floor, { method: "GET", path: pathOf(lineId) }, [HTTP_NOT_FOUND]),
    versions: async (lineId) => (await asked<{ items: DefinitionRowView<LineBody>[] }>(floor, { method: "GET", path: `${pathOf(lineId)}/versions` }))?.items ?? [],
    put: async (lineId, body) => (await asked<PutResult>(floor, { method: "PUT", path: pathOf(lineId), body }))!,
    archive: async (lineId) => {
      await done(floor, { method: "DELETE", path: pathOf(lineId) });
    },
  };
}

async function startRun(floor: Reachable, lineId: string, starting: StartRun): Promise<StartedRun> {
  return (await asked<StartedRun>(floor, { method: "POST", path: `/assembly-lines/${lineId}/start`, body: starting }))!;
}

// A refusal (404 for an unknown id, 409 for one that exists) throws the FloorProblem send raises.
function repositorySecretsApi(floor: Reachable): RepositorySecretsApi {
  return {
    get: async (repo) => (await asked<RepositorySecretView>(floor, { method: "GET", path: "/repository-secrets", query: { repo } }))!,
    setKey: async (repo, key, value) => (await asked<RepositorySecretQueued>(floor, { method: "PUT", path: `/repository-secrets/keys/${encodeURIComponent(key)}`, body: { repo, value } }))!,
    deleteKey: async (repo, key) => (await asked<RepositorySecretQueued>(floor, { method: "DELETE", path: `/repository-secrets/keys/${encodeURIComponent(key)}`, query: { repo } }))!,
    report: async (clusterId, report) => {
      await done(floor, { method: "PUT", path: `/clusters/${clusterId}/repository-secrets`, body: report });
    },
    changes: async (clusterId) => (await asked<RepositorySecretChange[]>(floor, { method: "GET", path: `/clusters/${clusterId}/repository-secret-changes` })) ?? [],
    settle: async (clusterId, changeId, error) => {
      await done(floor, { method: "POST", path: `/clusters/${clusterId}/repository-secret-changes/${changeId}/settled`, body: error === undefined ? {} : { error } });
    },
  };
}

function clustersApi(floor: Reachable): ClustersApi {
  return {
    register: async (id, registration) => {
      await done(floor, { method: "PUT", path: `/clusters/${id}`, body: registration });
    },
    create: async (id, tags) => (await asked<{ token: string }>(floor, { method: "POST", path: "/clusters", body: { id, tags } }))!,
    list: async () => (await asked<ClusterView[]>(floor, { method: "GET", path: "/clusters" }))!,
    pause: async (id) => {
      await done(floor, { method: "PUT", path: `/clusters/${id}/paused`, body: { paused: true } });
    },
    resume: async (id) => {
      await done(floor, { method: "PUT", path: `/clusters/${id}/paused`, body: { paused: false } });
    },
    remove: async (id) => {
      await done(floor, { method: "DELETE", path: `/clusters/${id}` });
    },
    issueToken: async (id, options = {}) =>
      (await asked<{ token: string }>(floor, { method: "POST", path: `/clusters/${id}/token`, body: options.revokePrevious ? { revokePrevious: true } : {} }))!,
  };
}

function migrationsApi(floor: Reachable): MigrationsApi {
  const rows = definitionApi<MigrationBody>(floor, "migrations");

  return {
    list: () => rows.list(),
    get: (name) => rows.get(name),
    put: (name, sha256) => rows.put(name, { sha256 }),
  };
}

// Health is unauthenticated, so a probe answers rather than throwing when the floor is not up yet.
function healthApi(floor: Reachable): HealthApi {
  const answers = async (path: string): Promise<boolean> => {
    try {
      return (await asked<{ status: string }>(floor, { method: "GET", path })) !== null;
    } catch {
      return false;
    }
  };

  return {
    live: () => answers("/healthz"),
    ready: () => answers("/readyz"),
    version: async () => (await asked<Version>(floor, { method: "GET", path: "/version" }))!,
  };
}

function agentDefinitionsApi(floor: Reachable): AgentDefinitionsApi {
  return {
    ...definitionApi<AgentDefinitionBody>(floor, "agent-definitions"),
    presence: async () => (await asked<Record<string, AgentPresence>>(floor, { method: "GET", path: "/agent-definitions/presence" })) ?? {},
    clusters: async (id) => (await asked<{ items: ClusterHolding<AgentDefinitionBody>[] }>(floor, { method: "GET", path: `/agent-definitions/${id}/clusters` }))?.items ?? [],
    recipes: (id) => asked<AgentRecipes<AgentDefinitionBody>>(floor, { method: "GET", path: `/agent-definitions/${id}/recipes` }, [HTTP_NOT_FOUND]),
  };
}
