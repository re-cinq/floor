// Process entry: a tiny liveness server plus the claim loop; no Kubernetes readiness probe, an apiserver blip should not take the agent out of rotation.

import { createServer, type Server } from "node:http";
import { createFloorClient, createVisitClient, serviceToken, visitToken } from "@re-cinq/floor-client";
import { KubeAgentResourcesApi } from "./kube/agent-resources.js";
import { KubeSecretKeyWriter } from "./kube/secret-writer.js";
import { KubeSecretKeyReader } from "./kube/secret-reader.js";
import { DEFAULT_SECRET_NAME, KubeLauncher } from "./kube/kube-launcher.js";
import { postHeldBody, runClaimLoop, type EndedVisits } from "./claim-loop.js";
import { KubeRecipeHolder } from "./kube/kube-recipe-holder.js";
import { watchRecipes } from "./kube/recipe-watch.js";
import { catalogReader } from "./kube/model-catalog.js";
import { subsystemReader } from "./kube/subsystem-versions.js";
import { agentsNamespace } from "./kube/clients.js";
import { parseKeyByFamily } from "./domain/model-secret.js";
import { createStoppable } from "./lib/stoppable.js";

const HTTP_OK = 200;
const MS_PER_SECOND = 1000;

async function main(): Promise<void> {
  const floor = createFloorClient({
    url: env("FLOOR_API_URL"),
    token: serviceToken(env("FLOOR_CLUSTER_AGENT_TOKEN")),
  });
  const { running, sleep, stop } = createStoppable();

  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  const clusterId = env("FLOOR_CLUSTER_ID");
  const healthServer = startHealthServer(Number(process.env.FLOOR_HEALTH_PORT ?? "8080"));
  const { launcher, recipes, reportHeld } = kubeSide({ floor, clusterId });

  watchRecipes({ report: reportHeld, onError: onWatchError, running });
  await runClaimLoop({
    floor,
    clusterId,
    recipes,
    launcher,
    tags: [...claimTags(), `cluster:${clusterId}`],
    ...registration(),
    endedVisits: endedVisits(),
    ...loopTimings(),
    running,
    sleep,
    onError,
  });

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
  const recipes = new KubeRecipeHolder({ resources, modelSecretKeys });
  const launcher = new KubeLauncher({
    resources,
    secrets: new KubeSecretKeyWriter(),
    secretName: process.env.FLOOR_AGENT_SECRETS_NAME ?? DEFAULT_SECRET_NAME,
    modelSecretKeys,
    readKeys: (secretName) => secretReader.readKeys(secretName),
  });

  async function reportHeld(definitionId: string): Promise<void> {
    const body = await recipes.heldBodyOf(definitionId);

    if (body) await postHeldBody(reporting, definitionId, body);
  }

  return { launcher, recipes, reportHeld };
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

// How long the loop rests and waits, where the environment says other than its defaults.
function loopTimings() {
  return {
    idleMs: millisecondsOf(process.env.FLOOR_CLAIM_IDLE_MS),
    maxIdleMs: millisecondsOf(process.env.FLOOR_CLAIM_MAX_IDLE_MS),
    endedGraceMs: millisecondsOf(process.env.FLOOR_ENDED_AGENT_GRACE_MS),
    endedCheckMs: millisecondsOf(process.env.FLOOR_ENDED_AGENT_CHECK_MS),
  };
}

function onError(error: unknown): void {
  console.error("[cluster-agent] the floor could not be reached; trying again:", error instanceof Error ? error.message : error);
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

function millisecondsOf(given: string | undefined): number | undefined {
  const parsed = Number(given);

  return given && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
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
