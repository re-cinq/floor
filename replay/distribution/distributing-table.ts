// From each rule of distributing.maude, unknown-cluster.maude and local-agents.maude to what a service or a cluster's agent does.
import type { FloorBackend } from "../floor.js";
import { DistributingReplay, type DistributingStart } from "./distributing-replay.js";

type Listed = [string, "never" | { seenAt: number }];
type Counted = [string, number];
type Holding = [string, string, number];
type Change = [string, string, number, string];

// The facts each module declares. Another fact is said only when the floor holds something of it, which the replay then reports.
const ALWAYS = ["cluster", "definitionLatest", "definitionChange"];
const FACTS = {
  distributing: [...ALWAYS, "clusterToken", "clusterHolds", "distributionPutAsked"],
  unknown: [...ALWAYS, "clusterToken", "clusterHolds", "now", "clusterToCreate"],
  local: [...ALWAYS, "localAgents"],
};

type Start = (world: DistributingStart) => Promise<void>;

const NOTHING: DistributingStart = { now: [], clusters: [], ownTokens: [], toCreate: [], latest: null, holding: [], changed: [], putAsked: [], local: [] };

export function distributingTable(backend: FloorBackend) {
  let replay: DistributingReplay | undefined;

  const claim = (cluster: string) => replay!.claim(cluster);
  // One call of the code, so one function: applying and acking a gone definition are the agent going on.
  const answer = (cluster: string, version: number) => replay!.answer(cluster, version);
  const fail = (cluster: string, version: number) => replay!.fail(cluster, version);
  const handling = { "distribution-cluster-claims-change": claim, "distribution-cluster-applies-latest": answer, "distribution-change-fails": fail };
  const readOf = (declared: string[]) => async () => Object.fromEntries(Object.entries(await replay!.facts()).filter(([name, held]) => declared.includes(name) || held.length > 0));

  const put = (definition: string) => replay!.put(definition);
  const registerUnknown = (cluster: string) => replay!.registerUnknown(cluster);

  const open = async (world: DistributingStart) => {
    await replay?.stop();
    replay = await DistributingReplay.open(backend, world);
  };

  return {
    read: readOf(FACTS.distributing),
    readUnknown: readOf(FACTS.unknown),
    readLocal: readOf(FACTS.local),
    table: { ...handling, start: startOf(open), "distribution-new-version-is-put": put, "distribution-change-of-gone-definition-is-acked": answer },
    unknown: { ...handling, start: (now: number[], clusterToCreate: string[]) => open({ ...NOTHING, now, toCreate: clusterToCreate, latest: 1 }), "distribution-unknown-cluster-registers": registerUnknown },
    local: { start: (cluster: Listed[], localAgents: string[]) => open({ ...NOTHING, clusters: cluster, latest: 1, changed: localAgents, local: localAgents }), "distribution-cluster-claims-change": claim, "distribution-change-fails": fail },
    stop: async () => replay?.stop(),
  };
}

function startOf(open: Start) {
  // The parameters are the facts of the start, by name.
  // eslint-disable-next-line max-params
  return (cluster: Listed[], clusterToken: Counted[], definitionLatest: Counted[], clusterHolds: Holding[], definitionChange: Change[], distributionPutAsked: string[]) =>
    open({ ...NOTHING, clusters: cluster, ownTokens: clusterToken.map(([id]) => id), latest: definitionLatest[0]?.[1] ?? null, holding: clusterHolds.map(([id]) => id), changed: definitionChange.map(([, id]) => id), putAsked: distributionPutAsked });
}
