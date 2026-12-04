// The bag: start items folded with each done visit's produced items, in visit order, later wins.

import { bagOf, enforce } from "@re-cinq/floor-assembly-lines";
import type { ProduceSpec } from "@re-cinq/floor-contracts";
import type { DefinitionCatalog } from "./definitions.js";
import type { Item, Run, StationBody, Visit } from "./types.js";

/** What a store must offer for its bag to be read: the run, its visits, and the stations' produces. */
export interface BagSource {
  runs: { get(runId: string): Promise<Run | null>; visits(runId: string): Promise<Visit[]> };
  definitions: DefinitionCatalog;
}

export interface BagReaders {
  /** The bag of the run with this id. */
  bag(runId: string): Promise<Record<string, Item>>;
  /** The bag of this run. */
  bagOf(run: Run): Promise<Record<string, Item>>;
}

/** The two ways a store reads a bag, the same for every store. */
export function bagReaders({ runs, definitions }: BagSource): BagReaders {
  const bagOfRun = async (run: Run) => foldBag(definitions, run.startItems, await runs.visits(run.id));

  return {
    bag: async (runId) => {
      const run = await runs.get(runId);

      enforce(run, `no run "${runId}"`);

      return bagOfRun(run);
    },
    bagOf: bagOfRun,
  };
}

async function foldBag(
  definitions: DefinitionCatalog,
  startItems: Record<string, Item>,
  visits: Visit[],
): Promise<Record<string, Item>> {
  const producesByHash = await producesOfEachStation(definitions, visits);

  return bagOf(startItems, visits, (stationHash) => producesByHash.get(stationHash));
}

async function producesOfEachStation(
  definitions: DefinitionCatalog,
  visits: Visit[],
): Promise<Map<string, readonly ProduceSpec[] | undefined>> {
  const stationHashes = new Set(visits.flatMap((visit) => (visit.stationHash ? [visit.stationHash] : [])));
  const entries = await Promise.all([...stationHashes].map((hash) => producesOfStation(definitions, hash)));

  return new Map(entries);
}

async function producesOfStation(definitions: DefinitionCatalog, hash: string) {
  const station = await definitions.byHashOnly<StationBody>("station", hash);

  return [hash, station?.body.produces] as const;
}
