// Pure mapping: a visit's resolved brief onto the subsystem's resources: a recipe (AgentDefinition + Station) named after what it runs and shared by every visit that runs the same, and an Agent per visit carrying that visit's wiring. See ../../README.md.

import { createHash } from "node:crypto";

import { LaunchRefused } from "@floor/agent-runner";
import { GROUP, VERSION } from "@re-cinq/agent-contracts";
import type {
  Agent,
  AgentDefinition,
  AgentResources,
  ConversationRef,
  Station,
} from "@re-cinq/agent-contracts";
import type { BriefConversation, BriefNeed, BriefSettings, FileNeed, GitNeed, McpServerSettings, PodResources, ProduceSpec, VisitBrief } from "@re-cinq/floor-contracts";
import type { AgentSecret } from "./secrets-provider.js";
import { environmentOf } from "./pod-environment.js";
import { identityFor } from "./git-identity.js";
import { unissuedGatewayTokenKey } from "./gateway-token-keys.js";
import { GIT_CREDENTIAL_PARAMETER, GIT_CREDENTIAL_URL_PARAMETER, promptParameters, runParameters } from "@re-cinq/floor-assembly-lines";

export type DispatchNeed = BriefNeed;
export type DispatchProduce = ProduceSpec;

export type Conversation = BriefConversation;

export type DispatchSettings = BriefSettings;

export type DispatchMcpServer = McpServerSettings;

// The brief as the floor sends it, its `visitId` also the Agent's name, plus what the cluster agent settles itself. Its `floorBaseUrl` is the floor as the pod reaches it (docs/dev_loop.md: `host.minikube.internal` in dev).
export type DispatchBrief = Pick<
  VisitBrief,
  "visitId" | "runId" | "lineId" | "nodeId" | "floorBaseUrl" | "deadlineMinutes" | "needs" | "produces" | "conversation"
> & {
  /** The visit token, already written to `secretName` under this key by the caller; referenced as every `headers_secret` here. */
  tokenSecretKey: string;
  /** The visit token itself: what the pod's git credential helper presents to the floor. */
  visitToken: string;
  /** The `agent-secrets` key holding the API key for this visit's model family; omitted when the model needs none. */
  modelSecretKey?: string;
  /** The `agent-secrets` key holding the API key for the fallback model's family; omitted when there is no fallback or it needs none. */
  fallbackSecretKey?: string;
  /** The `secretName` key holding this visit's gateway token for each MCP server that asks for one, by the server's name; already written by the caller. */
  gatewayTokenKeys?: Record<string, string>;
  /** The MCP server whose gateway token the pod also sends the skills source, as the cluster is configured; none when left out. */
  skillsTokenServer?: string;
  secretName: string;
  /** Where the pod reads the definition's own secrets, as the cluster's secrets provider answered; left out, the Agent gets none of them. */
  agentSecrets?: AgentSecret[];
  settings: DispatchSettings;
};

export interface AgentTriple {
  agentDefinition: AgentDefinition;
  station: Station;
  agent: Agent;
}

const API_VERSION = `${GROUP}/${VERSION}`;

/** Marks a Station or AgentDefinition as one the cluster agent made, and may remove once no Agent runs it. */
export const RECIPE_LABEL = "floor.re-cinq.com/recipe";
const STATION_LABEL = "agents.re-cinq.com/station";
const AGENT_DEFINITION_LABEL = "agents.re-cinq.com/agent-definition";
const RECIPE_HASH_LENGTH = 12;
const AGENT_NAME_PREFIX = "floor-";

/** The name of a visit's own Agent. */
export function agentNameOf(visitId: string): string {
  return `${AGENT_NAME_PREFIX}${visitId}`;
}

/** The visit an Agent named by `agentNameOf` belongs to. */
export function visitIdOf(agentName: string): string {
  return agentName.slice(AGENT_NAME_PREFIX.length);
}

/** What a recipe is made of: the settings alone, never the visit, so a recipe pushed before any visit is the one a visit of the same settings names. */
export type RecipeInput = Pick<DispatchBrief, "settings" | "floorBaseUrl" | "modelSecretKey" | "fallbackSecretKey" | "gatewayTokenKeys" | "skillsTokenServer"> & { deadlineMinutes?: number };

export interface Recipe {
  name: string;
  agentDefinition: AgentDefinition;
  station: Station;
}

export function buildRecipe(input: RecipeInput): Recipe {
  const definitionSpec = recipeSpec(input);
  const stationSpec = (agentDefRef: string) => buildStationSpec(agentDefRef, input);
  const name = recipeName(definitionSpec, stationSpec(""));

  return {
    name,
    agentDefinition: { apiVersion: API_VERSION, kind: "AgentDefinition", metadata: recipeMetadata(name), spec: definitionSpec },
    station: { apiVersion: API_VERSION, kind: "Station", metadata: recipeMetadata(name), spec: stationSpec(name) },
  };
}

export function buildAgentTriple(input: DispatchBrief): AgentTriple {
  enforceGatewayTokenKeys(input);
  const recipe = buildRecipe(input);

  return { agentDefinition: recipe.agentDefinition, station: recipe.station, agent: buildAgent(recipe.name, input) };
}

// Named after its whole content, so every visit that runs the same settings shares it, and a new version or variant is a new one.
function recipeName(definitionSpec: AgentDefinition["spec"], stationSpec: Station["spec"]): string {
  const hash = createHash("sha256").update(JSON.stringify({ definitionSpec, stationSpec })).digest("hex");

  return `floor-${hash.slice(0, RECIPE_HASH_LENGTH)}`;
}

function recipeMetadata(name: string): { name: string; labels: Record<string, string> } {
  return { name, labels: { [RECIPE_LABEL]: "true" } };
}

// Only what the settings decide: nothing of the visit, or two visits could not share it.
function recipeSpec(input: RecipeInput): AgentDefinition["spec"] {
  return {
    model: input.settings.model,
    modelFallback: input.settings.modelFallback,
    prompt: input.settings.prompt,
    disallowed_tools: input.settings.disallowedTools,
    permission_mode: input.settings.permissionMode ?? "bypass",
    max_turns: input.settings.maxTurns,
    resources: recipeResources(input),
    output: { format: "stream-json" },
  };
}

function recipeResources(input: RecipeInput): AgentResources {
  return {
    env: envList(environmentOf({ needs: [], model: input.settings.model, fallback: input.settings.modelFallback, defined: input.settings.env })),
    secrets: modelSecret(input),
    skills: input.settings.skills,
    // Always set, skills or none: the subsystem fetches the agent's settings.json from here, and starts Claude pointing at it.
    skills_source: input.settings.skillsSource ?? `${input.floorBaseUrl}/skills`,
    skills_source_authorization_secret: skillsTokenKey(input),
    mcp_servers: mcpServersOf(input),
  };
}

// A server that asks for a gateway token is opened by the key holding this visit's token, so its recipe is this visit's alone; `visitToken` is the floor's own word and never reaches the subsystem.
function mcpServersOf(input: RecipeInput): AgentResources["mcp_servers"] {
  const servers = input.settings.mcpServers;

  return servers?.map(({ headersSecret, visitToken, ...server }) => ({
    ...server,
    headers_secret: visitToken ? (input.gatewayTokenKeys?.[server.name] ?? unissuedGatewayTokenKey(server.name)) : headersSecret,
  }));
}

// The skills source learns whose pod is downloading from the gateway token of the server the cluster names for it, and only for an agent that asks that server for one; any other agent downloads its skills with no credential.
function skillsTokenKey(input: RecipeInput): string | undefined {
  const servers = input.settings.mcpServers ?? [];
  const server = servers.find((candidate) => candidate.visitToken && candidate.name === input.skillsTokenServer);

  return server && (input.gatewayTokenKeys?.[server.name] ?? unissuedGatewayTokenKey(server.name));
}

// A visit's pod is never made to call a server that expects a token with none: the recipe pushed before any visit names a key nothing writes, and a visit must bring the key of each.
function enforceGatewayTokenKeys(input: DispatchBrief): void {
  const missing = (input.settings.mcpServers ?? []).find((server) => server.visitToken && !input.gatewayTokenKeys?.[server.name]);

  if (missing) throw new LaunchRefused(`MCP server "${missing.name}" asks for a gateway token, and station run "${input.visitId}" has no secret key holding one`);
}

function envList(env: Record<string, string> | undefined): { name: string; value: string }[] | undefined {
  if (!env) return undefined;

  return Object.entries(env).map(([name, value]) => ({ name, value }));
}

function modelSecret(input: RecipeInput): { name: string; ref: string }[] | undefined {
  const keys = [...new Set([input.modelSecretKey, input.fallbackSecretKey].filter((key): key is string => key !== undefined))];

  return keys.length > 0 ? keys.map((key) => ({ name: key, ref: key })) : undefined;
}

function buildStationSpec(agentDefRef: string, input: RecipeInput): Station["spec"] {
  return {
    agentDefRef,
    // The definition's budget, not the minutes this visit has left: those differ for every visit, and would give each its own recipe.
    deadlineMinutes: input.settings.timeoutMinutes ?? input.deadlineMinutes,
    // Never 0. At 0 the controller deletes a finished Agent at once, then reconciles the copy still in its cache and runs the job a second time. A visit's Agent is deleted when its abort is claimed.
    successfulRunsHistoryLimit: 1,
    failedRunsHistoryLimit: 1,
    template: { spec: { containers: [agentContainer(input.settings)] } },
  };
}

// No `resources` key at all when the definition sets none: the runtime's own default then applies.
function agentContainer(settings: DispatchSettings): { name: string; image: string; resources?: PodResources } {
  const container = { name: "agent", image: settings.image };

  return settings.podResources ? { ...container, resources: settings.podResources } : container;
}

function buildAgent(recipe: string, input: DispatchBrief): Agent {
  const gitNeed = gitNeedsOf(input).at(0);
  const fileNeeds = input.needs.filter((need): need is FileNeed => need.kind === "file");

  return {
    apiVersion: API_VERSION,
    kind: "Agent",
    // Labelled as the controller would, at creation, so no moment passes in which the recipe looks unused.
    metadata: { name: agentNameOf(input.visitId), labels: { [STATION_LABEL]: recipe, [AGENT_DEFINITION_LABEL]: recipe } },
    spec: {
      stationRef: recipe,
      taskId: input.visitId,
      targetRepo: gitNeed ? repoOwnerName(gitNeed.repoUrl) : undefined,
      branch: gitNeed?.ref,
      parameters: { ...runParameters(input), ...promptParameters(input.needs, input.produces), ...brokerParameters(input, gitNeed) },
      files: fileNeeds.map((need) => ({ path: need.path, url: need.url, headers_secret: input.tokenSecretKey })),
      repos: gitNeedsOf(input).map((need) => ({ name: need.name, url: need.repoUrl, ref: need.ref, path: need.path })),
      conversation: conversationRef(input),
      output: runOutput(input),
      env: runEnvironment(input),
      // On the Agent, never the recipe: the Secret is the repository's, and a recipe is shared by every visit of the same settings.
      secrets: input.agentSecrets?.length ? input.agentSecrets : undefined,
    },
  };
}

// The subsystem lifts these two out of the parameters and into the clone's credential helper, which asks the floor for a token when git authenticates. They go last, so no value need can take their names.
function brokerParameters(input: DispatchBrief, gitNeed: GitNeed | undefined): Record<string, string> {
  if (!gitNeed) return {};

  return { [GIT_CREDENTIAL_PARAMETER]: input.visitToken, [GIT_CREDENTIAL_URL_PARAMETER]: `${input.floorBaseUrl}/station-runs/${input.visitId}/git-credential` };
}

// `AgentSpec.targetRepo` wants `owner/name`; a git need's url is a full clone url. Best effort, informational only: the actual clone uses the full `repoUrl`.
function repoOwnerName(repoUrl: string): string {
  const match = /([^/]+\/[^/]+?)(?:\.git)?$/.exec(repoUrl);

  return match ? match[1]! : repoUrl;
}

// The floor's git identity for a visit that writes; a variable the definition sets itself wins, so it stays the recipe's.
function runEnvironment(input: DispatchBrief): { name: string; value: string }[] | undefined {
  const defined = input.settings.env ?? {};
  const told = Object.entries(identityFor(input.needs)).filter(([name]) => !(name in defined));

  return told.length > 0 ? told.map(([name, value]) => ({ name, value })) : undefined;
}

function runOutput(input: DispatchBrief): NonNullable<Agent["spec"]>["output"] {
  return {
    sinks: [{ type: "http", url: sinkUrl(input), headers_secret: input.tokenSecretKey }],
    watch: fileProducesOf(input).map((produce) => ({
      event: `produced.${produce.name}`,
      path: produce.path,
      upload: { url: `${input.floorBaseUrl}/blobs`, headers_secret: input.tokenSecretKey },
    })),
  };
}

function gitNeedsOf(input: DispatchBrief): GitNeed[] {
  return input.needs.filter((need): need is GitNeed => need.kind === "git");
}

// The pin is the visit id, not the resource name: the subsystem hands it to the agent as its session id, which must be a uuid.
function conversationRef(input: DispatchBrief): ConversationRef | undefined {
  const conversation = input.conversation;

  if (conversation.mode === "new" && !conversation.save) return undefined;

  return {
    source: `${input.floorBaseUrl}/conversations`,
    id: conversation.mode === "continue" ? conversation.sessionRef : undefined,
    pin: input.visitId,
    headers_secret: input.tokenSecretKey,
  };
}

function fileProducesOf(input: DispatchBrief): (DispatchProduce & { path: string })[] {
  return input.produces.filter(
    (produce): produce is DispatchProduce & { path: string } =>
      produce.kind === "file" && produce.path !== undefined,
  );
}

function sinkUrl(input: DispatchBrief): string {
  return `${input.floorBaseUrl}/station-runs/${input.visitId}/sink`;
}
