// What the stores hold of the agent definition and of the clusters, said as the facts of the model, and the bodies the replay puts and reports.
import { isDeepStrictEqual } from "node:util";
import { AGENT_DEFINITION_CHANGED } from "../../packages/store/src/clusters.js";
import type { DefinitionRow } from "../../packages/store/src/definitions.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { MemoryStores } from "../../packages/store/src/memory-stores.js";

export const KIND = "agent_definition";
export const DEFINITION = "shared";

const SETTINGS = { image: "agent:1", timeoutMinutes: 10 };

export const HELD_BODY = { settings: { ...SETTINGS, prompt: "write" } };

export const REPORTED_BODIES = {
  valid: { settings: { ...SETTINGS, prompt: "write as edited on the cluster" } },
  invalid: { settings: SETTINGS },
};

export type ReportedBody = keyof typeof REPORTED_BODIES;

const NEVER_IN_MODEL = 3;

/** The model numbers the versions: the one that was put is 1 and the adopted one is 2. It has no number for the invalid body as a version, so it gets one no state of the model holds. */
const NUMBERED: [unknown, number][] = [[HELD_BODY, 1], [REPORTED_BODIES.valid, 2], [REPORTED_BODIES.invalid, NEVER_IN_MODEL]];

export const numberOf = (body: unknown) => NUMBERED.find(([known]) => isDeepStrictEqual(known, body))![1];

const bodyName = (body: unknown) => (isDeepStrictEqual(body, REPORTED_BODIES.invalid) ? "invalid" : "valid");

const ADOPTED_BY = "cluster:";

/** A body that is no version of the definition is version 0 in the model. */
export async function versionOf(stores: MemoryStores, hash: string): Promise<number> {
  const stored = await stores.definitions().byHash(KIND, DEFINITION, hash);

  return stored ? numberOf(stored.body) : 0;
}

export function changesOf(stores: MemoryStores): FloorEvent[] {
  const { events } = stores.state.events;

  return events.filter((event) => event.name === AGENT_DEFINITION_CHANGED);
}

export function clusterOf({ tags }: FloorEvent): string {
  const [ownTag] = tags;

  return ownTag!.slice(ADOPTED_BY.length);
}

export const hashNamedBy = (change: FloorEvent) => (change.payload as { hash: string }).hash;

export function standingOf(change: FloorEvent): string {
  if (change.deadAt || change.droppedAt) return "given up";
  if (change.ackedAt) return "acked";

  return change.claimedAt ? "claimed" : "queued";
}

export async function factsOf(stores: MemoryStores) {
  const catalog = stores.definitions();
  const [latest, versions, holdings] = await Promise.all([catalog.latest(KIND, DEFINITION), catalog.versions(KIND, DEFINITION), stores.clusters().holdings(DEFINITION)]);

  return {
    definitionLatest: [[DEFINITION, numberOf(latest!.body)]],
    adoptedFrom: versions.filter(isAdopted).map(({ body, createdBy }) => [DEFINITION, numberOf(body), createdBy!.slice(ADOPTED_BY.length), bodyName(body)]),
    clusterHolds: await Promise.all(holdings.map(async ({ clusterId, hash }) => [clusterId, DEFINITION, await versionOf(stores, hash)])),
    definitionChange: await Promise.all(changesOf(stores).map(async (change) => [DEFINITION, clusterOf(change), await versionOf(stores, hashNamedBy(change)), standingOf(change)])),
  };
}

const isAdopted = ({ createdBy }: DefinitionRow<unknown>) => createdBy?.startsWith(ADOPTED_BY) ?? false;
