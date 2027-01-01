// From each rule of changes.maude to the step of the replay that does it.
import type { FloorBackend } from "../floor.js";
import { SecretsFloor } from "./secrets-floor.js";
import { secretFacts } from "./secrets-facts.js";

type ClusterFact = [string, { seenAt: number }];

const REFUSED = 500;

export function changesTable(backend: FloorBackend) {
  let world: SecretsFloor;

  const open = async (now: number[], cluster: ClusterFact[], secretOfOthers: string[] = [], admissionPolicy: string[] = []) => {
    world = await SecretsFloor.open(backend, now[0]!, cluster.map(([id, { seenAt }]) => ({ id, seenAt })));
    secretOfOthers.forEach((id) => world.makeOfOthers(id));
    admissionPolicy.forEach((id) => world.kubeOf(id).installPolicy());
  };

  return {
    read: () => secretFacts(world),
    open,
    world: () => world,
    steps: { ...agentSteps(() => world), ...serviceSteps(() => world) },
  };
}

function agentSteps(world: () => SecretsFloor) {
  const reports = async (cluster: string) => (await world().running(cluster))?.report();
  const restarts = async (cluster: string) => (await world().running(cluster))?.restart();
  const makes = async (cluster: string) => (await world().running(cluster))?.settleOldest("made");
  const fails = (cluster: string) => failOldest(world(), cluster);

  return {
    "secrets-agent-reports-sealing-key": reports,
    "secrets-agent-restarts": restarts,
    "secrets-change-settles-as-made": makes,
    "secrets-change-settles-as-failed": fails,
    "secrets-stale-set-settles-as-failed": fails,
  };
}

// An agent that cannot make a change: its cluster refuses every write of a Secret while it tries.
async function failOldest(world: SecretsFloor, cluster: string): Promise<void> {
  const agent = await world.running(cluster);

  if (!agent) return;
  agent.kube.refuse("patch", "secrets", REFUSED);
  await agent.settleOldest("failed");
  agent.kube.allow("patch", "secrets");
}

function serviceSteps(world: () => SecretsFloor) {
  const sets = () => world().setKey();
  const deletes = () => world().deleteKey();
  const removes = (cluster: string) => world().removeCluster(cluster);
  const revokes = (cluster: string) => world().revokeToken(cluster);
  const registers = (cluster: string) => world().register(cluster);
  const tick = async () => world().passTime();

  return {
    "secrets-service-sets-key": sets,
    "secrets-service-deletes-key": deletes,
    "secrets-cluster-is-removed": removes,
    "secrets-cluster-token-is-revoked": revokes,
    "cluster-agent-registers": registers,
    "time-passes": tick,
  };
}

/** The steps without the ones a replay leaves to another. */
export function without<Steps extends object, Name extends keyof Steps>(steps: Steps, names: Name[]): Omit<Steps, Name> {
  return Object.fromEntries(Object.entries(steps).filter(([name]) => !names.includes(name as Name))) as Omit<Steps, Name>;
}

/** A live agent asks every five seconds, so a set waits a day only for a cluster that is away. */
export function expirySteps(world: () => SecretsFloor) {
  const waits = async (cluster: string) => {
    if (world().agents.has(cluster) && !(await world().running(cluster))) world().passDay();
  };

  const asks = async () => {
    for (const id of world().agents.keys()) await (await world().running(id))?.ask();
  };

  return { "secrets-set-waits-a-day": waits, "secrets-agent-asks-for-changes": asks };
}
