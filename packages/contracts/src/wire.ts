// What a floor's routes answer beyond the plain definition bodies: the shapes that exist only on the wire, and had no name anywhere before this file.
import type { ProduceSpec } from "./definitions.js";

/** RFC 9457. Every error a floor answers is one of these, as `application/problem+json`. */
export interface Problem {
  /** `about:blank` today. Typed wide so a floor may name its own problems later without breaking a client. */
  type: string;
  title: string;
  status: number;
  detail?: string;
  /** What a 400 lists when a body failed to parse, one sentence a field. */
  errors?: string[];
}

export interface ValueNeed {
  name: string;
  kind: "value";
  value: string;
}

export interface FileNeed {
  name: string;
  kind: "file";
  path: string;
  url: string;
}

/** The floor states intent, never a credential: git asks the floor for one when it needs it. */
export interface GitNeed {
  name: string;
  kind: "git";
  path: string;
  repoUrl: string;
  ref: string;
  access: "read" | "write";
}

/** One thing a visit was promised, resolved: a value is its text, a file and a repository are places to read. */
export type BriefNeed = ValueNeed | FileNeed | GitNeed;

/** `sessionRef` names the conversation this visit continues. The store calls the same field `visitId`; the route renames it on the way out, and this is the name a client sees. */
export type BriefConversation = { mode: "new"; save: boolean } | { mode: "continue"; sessionRef: string };

export interface McpServerSettings {
  name: string;
  transport: "stdio" | "http" | "sse";
  command?: string;
  args?: string[];
  url?: string;
  headersSecret?: string;
  /** http and sse: asks for a gateway token, and holds none. The floor signs one for each visit, a JWT for this server that arrives in `VisitBrief.serverTokens`, and the pod presents it in place of a header kept in a secret. Never beside `headersSecret`. Not the visit token (`VisitBrief.token`, `visitToken()` of `@re-cinq/floor-client`), the HMAC token a visit presents to the floor's own routes. */
  visitToken?: GatewayTokenSettings;
  /** http and sse: headers whose values the pod reads from the cluster's agent-secrets, by key. */
  headers?: SecretRef[];
  /** stdio: env vars of the server process, valued the same way. */
  env?: SecretRef[];
}

/** Who a gateway token is for, and what it may do there. Both are the server's own words: the floor signs them and reads neither. */
export interface GatewayTokenSettings {
  audience: string;
  scopes: string[];
}

export interface SecretRef {
  name: string;
  ref: string;
}

/** An agent definition's `config`, under the names the wire uses rather than the snake_case a definition is authored in. */
export interface ExecutorSettings {
  disallowedTools?: string[];
  skills?: string[];
  skillsSource?: string;
  mcpServers?: McpServerSettings[];
  env?: Record<string, string>;
  /** Environment variables of the agent, each valued from a key of the Secret `VisitBrief.repositorySecret` names. */
  secrets?: SecretRef[];
  permissionMode?: "auto" | "bypass";
  maxTurns?: number;
  podResources?: PodResources;
}

/** Kubernetes quantities by resource name (`cpu`, `memory`, `ephemeral-storage`), as the agent's container is asked for and held to. */
export interface PodResources {
  requests?: Record<string, string>;
  limits?: Record<string, string>;
}

/** `timeoutMinutes` is the definition's own work budget, the same for every visit; `VisitBrief.deadlineMinutes` is what is left of this visit's. */
export type BriefSettings = ExecutorSettings & { model?: string; modelFallback?: string; prompt: string; image: string; timeoutMinutes?: number };

/** `GET /station-runs/:id/brief`: everything an executor needs to run one visit, and a token that reaches only this visit. */
export interface VisitBrief {
  visitId: string;
  /** The assembly run this visit belongs to. */
  runId: string;
  /** The assembly line that run walks. */
  lineId: string;
  /** The node of that line this visit is a pass at: with `runId`, what a station keys per-node state on. */
  nodeId: string;
  iteration: number;
  floorBaseUrl: string;
  token: string;
  deadlineMinutes: number;
  settings: BriefSettings | null;
  needs: BriefNeed[];
  produces: ProduceSpec[];
  conversation: BriefConversation;
  modelSecretKey?: string;
  /** The Kubernetes Secret kept for the run's repository in the agents' namespace, which `settings.secrets` are read from. Absent when the definition names no secrets. */
  repositorySecret?: string;
  /** One gateway token for each MCP server whose settings carry `visitToken`, by the server's name. Absent when none asks. */
  serverTokens?: Record<string, string>;
}

interface ClaimedFields {
  id: string;
  tags: string[];
  attempts: number;
}

/** `POST /events/claim` answers only what a worker may take: a visit to dispatch or abort, or an agent definition whose latest version this cluster should hold. */
export type ClaimedEvent =
  | (ClaimedFields & { name: "station_run.dispatch" | "station_run.abort"; payload: { visitId: string } })
  | (ClaimedFields & { name: "agent_definition.changed"; payload: { id: string; hash: string } });

/** all: every live cluster holds the latest version. some: a cluster holds a version, but not every one the latest. none: no cluster holds any. */
export type PresenceState = "all" | "some" | "none";

export interface ClusterPresence {
  id: string;
  /** The version this cluster's kube holds; null when it holds none. */
  hash: string | null;
  current: boolean;
}

/** `GET /agent-definitions/presence`, by agent definition id. */
export interface AgentPresence {
  state: PresenceState;
  latest: string;
  clusters: ClusterPresence[];
  /** Whether the live clusters' model catalogs can run the definition's model; "unverified" when none can tell. */
  modelAvailable: true | false | "unverified";
}

/** The agent subsystem a cluster runs, as its `agent-subsystem-versions` ConfigMap says: its release and the CLI each vendor's pod runs, by vendor (`claude`, `codex`, `gemini`, `opencode`). */
export interface SubsystemVersions {
  version: string;
  clis: Record<string, string>;
}

/** A model vendor's name as the catalog keys it (`claude`, `codex`, `gemini`, `opencode`). */
export type ModelVendor = string;

export interface CatalogModel {
  id: string;
  displayName: string;
}

/** One vendor's slice of a cluster's model catalog: the models its key lists, or the `error` that stopped the listing. */
export interface CatalogVendor {
  vendor: ModelVendor;
  provider: string;
  secretRefs: string[];
  error: string;
  models: CatalogModel[];
}

/** The status of the `ModelCatalog default` a cluster publishes. */
export interface ModelCatalogStatus {
  refreshedAt: string;
  vendors: CatalogVendor[];
}

/** `PUT /clusters/{id}`: what a cluster agent sends each time it registers. `build` and `subsystem` are absent from an older agent; `subsystem` is null when the cluster's ConfigMap could not be read. */
export interface ClusterRegistration {
  tags: string[];
  build?: string;
  subsystem?: SubsystemVersions | null;
  models?: ModelCatalogStatus | null;
}

/** One live cluster on `GET /version`: the cluster agent's build and the subsystem it last reported. */
export interface ClusterVersions {
  id: string;
  build: string | null;
  subsystem: SubsystemVersions | null;
  /** The status of its subsystem's `ModelCatalog default`: the models it can run; null when the agent could not read it. */
  models: ModelCatalogStatus | null;
  lastSeenAt: string;
}

/** `GET /clusters`: one cluster the floor knows, live, offline or never seen. */
export interface ClusterView {
  id: string;
  tags: string[];
  registeredAt: string;
  /** Null for a cluster created and never seen. */
  lastSeenAt: string | null;
  /** Seen within the last few minutes. */
  live: boolean;
  /** Out of rotation: it registers, but its claims answer nothing. */
  paused: boolean;
  build: string | null;
  subsystem: SubsystemVersions | null;
  models: ModelCatalogStatus | null;
  /** Whether a token of its own was issued; false for a cluster on the service token. */
  ownToken: boolean;
}

/** `GET /agent-definitions/{id}/clusters`: what one cluster read back out of its kube. */
export interface ClusterHolding<Body = unknown> {
  clusterId: string;
  hash: string;
  body: Body;
  appliedAt: string;
}

/** `GET /agent-definitions/{id}/recipes`: the latest version, and the settings a visit of each variant is briefed with. `variant` null is the base. */
export interface AgentRecipes<Body = unknown> {
  id: string;
  hash: string;
  body: Body;
  /** The floor as a pod reaches it, as a visit's brief says it. */
  floorBaseUrl: string;
  recipes: { variant: string | null; settings: BriefSettings; modelSecretKey?: string }[];
}

/** What a floor answers for bytes it now keeps: `POST /blobs`, and a saved conversation. */
export interface BlobRef {
  hash: string;
  size: number;
}

export interface PutResult {
  hash: string;
  /** False when the same body was already there under the same hash. */
  created: boolean;
}

export type DefinitionKind = "line" | "repo_line" | "station" | "agent_definition" | "schedule" | "migration";

/** A migration is named by its file and known by what that file said, so the same name with different content is refused. */
export interface MigrationBody {
  sha256: string;
}

/** What git's credential helper reads. The floor mints none of these itself; it asks the provider it was given. */
export interface GitCredential {
  username: string;
  password: string;
}

/** A value sealed for one cluster agent's key, which the floor queues and cannot read back: an ephemeral X25519 public key, an AES-256-GCM nonce and the ciphertext with its tag, each base64. */
export interface SealedSecretValue {
  /** The first 16 hex characters of the SHA-256 of the public key it was sealed for. */
  keyId: string;
  ephemeralKey: string;
  nonce: string;
  ciphertext: string;
}

export type RepositorySecretOp = "set" | "delete";

/** One repository Secret as a cluster holds it: its name and keys, never a value. `managed` is false for a Secret the floor did not make. */
export interface HeldRepositorySecret {
  name: string;
  keys: string[];
  managed: boolean;
}

/** `PUT /clusters/{id}/repository-secrets`: what a cluster agent says of itself, at its start and every minute after. `sealingKey` is its raw X25519 public key, base64, made anew at every start. */
export interface RepositorySecretReport {
  sealingKey: string;
  secrets: HeldRepositorySecret[];
}

/** `GET /clusters/{id}/repository-secret-changes`: one change this cluster has yet to make. `sealed` is null for a delete. */
export interface RepositorySecretChange {
  id: string;
  secret: string;
  repo: string;
  key: string;
  action: RepositorySecretOp;
  sealed: SealedSecretValue | null;
}

/** `POST /clusters/{id}/repository-secret-changes/{changeId}/settled`: the change was made when `error` is left out. */
export interface RepositorySecretSettlement {
  error?: string;
}

/** A repository's Secret on one cluster. `ready` says a change can be sent there now: the cluster is live and reported a sealing key. */
export interface RepositorySecretOnCluster {
  clusterId: string;
  live: boolean;
  ready: boolean;
  /** Whether the cluster holds the Secret at all. */
  exists: boolean;
  /** False for a Secret made outside the floor, which the floor shows and never changes. */
  managed: boolean;
  keys: string[];
  observedAt: string;
  pending: { id: string; key: string; action: RepositorySecretOp; createdAt: string }[];
  failed: { id: string; key: string; action: RepositorySecretOp; error: string; settledAt: string }[];
}

/** `GET /repository-secrets?repo=`: the Secret the floor names for a repository, on every cluster that has reported. */
export interface RepositorySecretView {
  repo: string;
  secret: string;
  clusters: RepositorySecretOnCluster[];
}

/** `PUT` and `DELETE /repository-secrets/keys/{key}` answer 202 with the change queued for each cluster. */
export interface RepositorySecretQueued {
  secret: string;
  changes: { clusterId: string; id: string }[];
}
