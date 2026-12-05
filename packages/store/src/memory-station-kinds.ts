import { enforce } from "@re-cinq/floor-assembly-lines";
import type { DefinitionCatalog } from "./definitions.js";
import type { StoredVisit } from "./memory-open-visit.js";
import type { StationBody } from "./types.js";

/** A visit's station hash always comes from a stored station version, and no version is ever removed, so every hash resolves. */
export async function stationKindsOfVisits(definitions: DefinitionCatalog, visits: StoredVisit[]): Promise<Map<string, string>> {
  const hashes = [...new Set(visits.flatMap(({ stationHash }) => (stationHash === null ? [] : [stationHash])))];
  const kinds = await Promise.all(
    hashes.map(async (hash) => {
      const station = await definitions.byHashOnly<StationBody>("station", hash);

      enforce(station, `visit names station "${hash}" that was never stored`);

      return [hash, station.body.kind] as const;
    }),
  );

  return new Map(kinds);
}
