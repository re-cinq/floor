import Hapi from "@hapi/hapi";
import { registerAuth } from "./auth.js";
import type { Deps } from "./deps.js";
import { registerLiveSocket } from "./live/live-socket.js";
import { registerProblemResponses } from "./problem.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerMetricsRoutes } from "./routes/metrics.js";
import { registerWellKnownRoutes } from "./routes/well-known.js";
import { registerClusterRoutes } from "./routes/clusters.js";
import { registerRepositorySecretRoutes } from "./routes/repository-secrets.js";
import { registerDefinitionRoutes } from "./routes/definitions.js";
import { registerRunRoutes } from "./routes/runs.js";
import { registerStationRunRoutes } from "./routes/station-runs.js";
import { registerBlobRoutes } from "./routes/blobs.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerSinkRoutes } from "./routes/sink.js";
import { registerGitCredentialRoutes } from "./routes/git-credential.js";
import { registerConversationRoutes } from "./routes/conversations.js";
import { registerSkillRoutes } from "./routes/skills.js";
import { registerCostsRoutes } from "./routes/costs.js";
import { registerScheduleRoutes } from "./routes/schedules.js";
import { registerMigrationRoutes } from "./routes/migrations.js";
import { registerWorkerRoutes } from "./routes/workers.js";

const ROUTES = [
  registerClusterRoutes,
  registerRepositorySecretRoutes,
  registerDefinitionRoutes,
  registerRunRoutes,
  registerStationRunRoutes,
  registerBlobRoutes,
  registerEventRoutes,
  registerSinkRoutes,
  registerGitCredentialRoutes,
  registerConversationRoutes,
  registerCostsRoutes,
  registerScheduleRoutes,
  registerMigrationRoutes,
  registerWorkerRoutes,
];

export async function buildServer(deps: Deps, holdsLease: () => boolean, host = "0.0.0.0"): Promise<Hapi.Server> {
  const server = Hapi.server({ port: deps.config.port, host });

  registerAuth(server, { serviceToken: deps.config.serviceToken, visitTokenSecret: deps.config.visitTokenSecret, now: deps.now, clusters: deps.clusters });
  registerProblemResponses(server);
  registerHealthRoutes(server, { databaseProbe: deps.databaseProbe, holdsLease, clusters: deps.clusters });
  registerWellKnownRoutes(server, deps.config.gatewayKeys);
  registerMetricsRoutes(server, deps, { holdsLease });
  registerSkillRoutes(server);
  for (const register of ROUTES) register(server, deps);
  registerLiveSocket(server, deps);

  await server.initialize();

  return server;
}
