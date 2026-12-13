// The model catalog one cluster publishes on its floor's GET /version.
import type { ModelCatalogStatus } from "@re-cinq/floor-contracts";
import { withinTimeout } from "./clusters-list-request.js";
import { floorClientOf } from "./floor-client.js";
import { floorsOf, type FloorEntry } from "./floors-file.js";

/** The catalog of `cluster` on `floor`; null when there is none, or when the floor, its token or the cluster cannot be read. */
export async function catalogOf({ floor, cluster }: { floor: string; cluster: string }): Promise<ModelCatalogStatus | null> {
  const entry = floorsOf().find(({ name }) => name === floor);
  const token = entry && process.env[entry.token_env];

  return entry && token ? readCatalog(entry, token, cluster) : null;
}

async function readCatalog(entry: FloorEntry, token: string, cluster: string): Promise<ModelCatalogStatus | null> {
  try {
    const { clusters } = await withinTimeout(floorClientOf({ url: entry.url, token }).health.version());

    return clusters.find(({ id }) => id === cluster)?.models ?? null;
  } catch {
    return null;
  }
}
