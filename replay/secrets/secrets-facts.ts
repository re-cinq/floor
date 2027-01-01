// What the floor and the clusters hold of the one repository Secret, said as the facts of the model.
import type { ClusterSecretState, PendingSecretChange } from "@floor/store";
import { BASE, DAY_AND_ON, KEY, MS_PER_MINUTE, SECRET, type SecretsFloor } from "./secrets-floor.js";

const DAY_MS = 86_400_000;

export async function secretFacts(world: SecretsFloor) {
  const { floor } = world;
  const [clusters, states, sealed, changesOf] = await Promise.all([
    floor.clusters.list(),
    floor.repositorySecrets.states(SECRET),
    floor.repositorySecrets.sealingKeys(),
    pendingByCluster(world),
  ]);
  const ids = [...new Set([...clusters.map((cluster) => cluster.id), ...states.map((state) => state.clusterId)])];
  const withState = (passes: (state: ClusterSecretState) => boolean) => states.filter(passes).map((state) => state.clusterId);
  const inCluster = (passes: (id: string) => boolean) => [...world.agents.keys()].filter(passes);

  return {
    now: [world.clusterMinute],
    cluster: clusters.map((cluster) => [cluster.id, { seenAt: minuteOf(cluster.lastSeenAt!) }]),
    secretQueue: ids.map((id) => [id, queueOf(changesOf.get(id) ?? [], world, id)]),
    sealingKey: sealed.map((each) => each.clusterId),
    secretRecorded: withState((state) => state.keys.includes(KEY)),
    secretFailed: withState((state) => state.failed.some((change) => change.key === KEY)),
    secretKeyIn: inCluster((id) => KEY in world.kubeOf(id).secret(SECRET)).map((id) => [id, "shop"]),
    secretOfOthers: inCluster((id) => world.kubeOf(id).ofOthers(SECRET)),
    admissionPolicy: inCluster((id) => world.kubeOf(id).policyInstalled),
  };
}

async function pendingByCluster(world: SecretsFloor): Promise<Map<string, PendingSecretChange[]>> {
  const ids = [...world.agents.keys()];
  const { repositorySecrets } = world.floor;
  const pending = await world.peek(() => Promise.all(ids.map((id) => repositorySecrets.pending(id))));

  return new Map(ids.map((id, index) => [id, pending[index]!]));
}

const minuteOf = (moment: Date): number => ((moment.getTime() - BASE) % DAY_AND_ON) / MS_PER_MINUTE;

function queueOf(changes: PendingSecretChange[], world: SecretsFloor, id: string) {
  const named = changes.map((change) => nameOf(change, world, id));

  if (named.length === 0) return "noChange";

  return named.length === 1 ? named[0]! : { "_>>_": named };
}

function nameOf({ action, sealed, createdAt }: PendingSecretChange, world: SecretsFloor, id: string): string {
  if (action === "delete") return "removal";
  if (world.time().getTime() - createdAt.getTime() > DAY_MS) return "oldSet";

  return sealed!.keyId === world.keyIdOf(id) ? "set" : "staleSet";
}
