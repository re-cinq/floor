// Process entry: a tiny liveness server plus the claim loop; no Kubernetes readiness probe, an apiserver blip should not take the agent out of rotation.

import { createServer, type Server } from "node:http";
import { createFloorClient, createVisitClient, serviceToken, visitToken } from "@re-cinq/floor-client";
import { KubeAgentResourcesApi } from "./kube/agent-resources.js";
import { KubeSecretKeyWriter } from "./kube/secret-writer.js";
import { KubeSecretKeyReader } from "./kube/secret-reader.js";
import { DEFAULT_SECRET_NAME, KubeLauncher } from "./kube/kube-launcher.js";
import { createStoppable, loopTimingsFrom, postHeldBody, runClaimLoop, type EndedVisits } from "@floor/agent-runner";
import { KubeRecipeHolder } from "./kube/kube-recipe-holder.js";
import { watchRecipes } from "./kube/recipe-watch.js";
import { catalogReader } from "./kube/model-catalog.js";
import { subsystemReader } from "./kube/subsystem-versions.js";
import { agentsNamespace } from "./kube/clients.js";
import { parseKeyByFamily } from "./domain/model-secret.js";
import { createSealingKeys } from "./domain/sealing.js";
import { createSecretSync, runSecretSyncLoop } from "./domain/secret-sync.js";
import { KubeRepositorySecrets } from "./kube/repository-secrets.js";

const HTTP_OK = 200;
const MS_PER_SECOND = 1000;

async function main(): Promise<void> {
  const { running, sleep, stop } = createStoppable();

  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const timings = loopTimingsFrom(process.env);
  const clusterId = env("FLOOR_CLUSTER_ID");
  const floor = createFloorClient({
    url: env("FLOOR_API_URL"),
    token: serviceToken(env("FLOOR_CLUSTER_AGENT_TOKEN")),
  });
  const healthServer = startHealthServer(Number(process.env.FLOOR_HEALTH_PORT ?? "8080"));
  const { launcher, recipes, reportHeld } = kubeSide({ floor, clusterId });

  watchRecipes({ report: reportHeld, onError: onWatchError, running });
  await runLoops({ floor, clusterId, recipes, launcher, ...timings }, { running, sleep });
  healthServer.close();
  // A probe may hold its connection open, and close() alone waits for it.
  healthServer.closeAllConnections();
  console.log("[cluster-agent] stopped");
}

// The Kubernetes side of the agent: what starts its Agents, what holds its recipes, and how a recipe kube holds is reported to the floor.
function kubeSide(reporting: Parameters<typeof postHeldBody>[0]) {
  const resources = new KubeAgentResourcesApi();
  const modelSecretKeys = parseKeyByFamily(process.env.FLOOR_MODEL_SECRET_KEYS);
  const secretReader = new KubeSecretKeyReader();
  const skillsTokenServer = process.env.FLOOR_SKILLS_TOKEN_SERVER || undefined;
  const recipes = new KubeRecipeHolder({ resources, modelSecretKeys, skillsTokenServer });
  const launcher = new KubeLauncher({
    resources,
    secrets: new KubeSecretKeyWriter(),
    secretName: process.env.FLOOR_AGENT_SECRETS_NAME ?? DEFAULT_SECRET_NAME,
    modelSecretKeys,
    skillsTokenServer,
    readKeys: (secretName) => secretReader.readKeys(secretName),
    readSubsystem: subsystemReader(process.env.FLOOR_SUBSYSTEM_NAMESPACE || agentsNamespace()),
  });

  async function reportHeld(definitionId: string): Promise<void> {
    const body = await recipes.heldBodyOf(definitionId);

    if (body) await postHeldBody(reporting, definitionId, body);
  }

  return { launcher, recipes, reportHeld };
}

// The claim loop, and beside it, not inside it, the secret sync: a repository's Secret is changed whether or not a visit is waiting.
async function runLoops(claiming: Pick<Parameters<typeof runClaimLoop>[0], "floor" | "clusterId" | "recipes" | "launcher" | keyof ReturnType<typeof loopTimingsFrom>>, { running, sleep }: Pick<ReturnType<typeof createStoppable>, "running" | "sleep">): Promise<void> {
  const { floor, clusterId } = claiming;
  const secrets = managesRepositorySecrets() ? runSecretSyncLoop({ sync: secretSync(floor.repositorySecrets, clusterId), running, sleep, onError: onSecretSyncError }) : Promise.resolve();

  await runClaimLoop({ ...claiming, tags: [...claimTags(), `cluster:${clusterId}`], ...registration(), endedVisits: endedVisits(), running, sleep, onError });
  await secrets;
}

// Only where the chart gave this agent the Role for it (clusterAgent.manageRepositorySecrets): without it the agent reports no sealing key, and the floor refuses a secret set through it.
function managesRepositorySecrets(): boolean {
  return process.env.FLOOR_REPOSITORY_SECRETS === "1";
}

// The key pair is made here, once for this process: a value the floor sealed for an earlier start is set again.
function secretSync(floor: Parameters<typeof createSecretSync>[0]["floor"], clusterId: string) {
  return createSecretSync({ clusterId, floor, keys: createSealingKeys(), store: new KubeRepositorySecrets(), now: Date.now });
}

// What this cluster registers with, from its environment: its build, subsystem and model catalog.
function registration() {
  return {
    build: process.env.FLOOR_BUILD_SHA,
    readSubsystem: subsystemReader(process.env.FLOOR_SUBSYSTEM_NAMESPACE || agentsNamespace()),
    readModels: catalogReader(process.env.FLOOR_SUBSYSTEM_NAMESPACE || agentsNamespace()),
  };
}

// A visit whose Agent ended with no report is failed as that visit: with the token its dispatch wrote, on the floor's own address.
function endedVisits(): EndedVisits {
  return {
    failEnded: ({ visitId, token, reason }) => createVisitClient({ url: env("FLOOR_API_URL"), token: visitToken(token), visitId }).failEnded(reason),
  };
}

function onError(error: unknown): void {
  console.error("[cluster-agent] the floor could not be reached; trying again:", error instanceof Error ? error.message : error);
}

function onSecretSyncError(error: unknown): void {
  console.error("[cluster-agent] the repository secrets could not be synced; trying again:", error instanceof Error ? error.message : error);
}

function onWatchError(error: unknown): void {
  console.error("[cluster-agent] the recipe watch dropped; reopening:", error instanceof Error ? error.message : error);
}

function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;

  if (value === undefined) {
    throw new Error(`missing required environment variable ${name}`);
  }

  return value;
}

function claimTags(): string[] {
  return (process.env.FLOOR_CLUSTER_AGENT_TAGS ?? "kind:agent")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function startHealthServer(port: number): Server {
  const startedAt = Date.now();

  return createServer((req, res) => {
    res.writeHead(HTTP_OK, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: "ok", uptimeSeconds: Math.floor((Date.now() - startedAt) / MS_PER_SECOND) }));
  }).listen(port);
}

main().catch((err) => {
  console.error("[cluster-agent] fatal:", err);
  process.exit(1);
});
