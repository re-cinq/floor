// Connected workers (docs/api_sketch.md): the last claim each tag saw. A service's alone, as every route is that does not say otherwise.
import type { Server } from "@hapi/hapi";
import type { WorkerClaimView } from "@re-cinq/floor-contracts";
import type { Deps } from "../deps.js";

export function registerWorkerRoutes(server: Server, deps: Deps): void {
  server.route({ method: "GET", path: "/workers", handler: listWorkers.bind(null, deps) });
}

async function listWorkers(deps: Deps): Promise<WorkerClaimView[]> {
  const claims = await deps.workerClaims.list();

  return claims.map(({ tag, claimedBy, lastClaimAt }) => ({ tag, claimedBy, lastClaimAt: lastClaimAt.toISOString() }));
}
