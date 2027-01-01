// A cluster is created, registers and claims through the routes a service and a cluster agent call; what the floor holds is read from GET /clusters and GET /workers, on a clock of the replay's own that stands at minute 0.
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type Seen = "never" | { seenAt: number };

export interface Given {
  cluster: [string, Seen][];
  clusterToCreate: string[];
  clusterPaused: string[];
  olderAgent: string[];
}

interface ListedCluster {
  id: string;
  lastSeenAt: string | null;
  paused?: boolean;
  pausedAt?: string | null;
}

const NOW = new Date("2026-01-01T00:00:00Z");
const MS_PER_MINUTE = 60_000;
const AGENT_TAG = "kind:agent";
// The agent of a cluster nobody created holds no token the floor knows.
const NO_TOKEN = "a token the floor never minted";

export class ClustersReplay {
  private readonly tokens = new Map<string, string>();
  private readonly named: string[];
  private readonly older: string[];

  private constructor(
    private readonly floor: ReplayedFloor,
    given: Given,
  ) {
    this.named = [...given.cluster.map(([id]) => id), ...given.clusterToCreate];
    this.older = given.olderAgent;
  }

  static async open(backend: FloorBackend, given: Given): Promise<ClustersReplay> {
    const replay = new ClustersReplay(await backend.empty(() => NOW), given);

    await replay.setUp(given);

    return replay;
  }

  async create(cluster: string): Promise<void> {
    const { result } = await call(this.floor, { method: "POST", url: "/clusters", payload: { id: cluster, tags: [AGENT_TAG] } });
    const { token } = result as { token?: string };

    if (token) this.tokens.set(cluster, token);
  }

  async register(cluster: string): Promise<void> {
    const tags = [AGENT_TAG, `cluster:${cluster}`];
    const payload = this.older.includes(cluster) ? { tags } : { tags, build: "build-1" };

    await call(this.floor, { method: "PUT", url: `/clusters/${cluster}`, payload }, this.tokenOf(cluster));
  }

  async claim(cluster: string): Promise<void> {
    await call(this.floor, { method: "POST", url: "/events/claim", payload: { tags: [AGENT_TAG], limit: 1 } }, this.tokenOf(cluster));
  }

  async facts() {
    const [clusters, workers] = await Promise.all([call(this.floor, { method: "GET", url: "/clusters" }), call(this.floor, { method: "GET", url: "/workers" })]);
    const listed = clusters.result as ListedCluster[];
    const claims = workers.result as { tag: string; claimedBy: string }[];

    return {
      now: [0],
      cluster: listed.map(({ id, lastSeenAt }) => [id, seenOf(lastSeenAt)]),
      clusterPaused: listed.filter(isPaused).map(({ id }) => id),
      clusterToCreate: this.named.filter((id) => !listed.some((known) => known.id === id)),
      agentTagClaimedBy: claims.filter(({ tag }) => tag === AGENT_TAG).map(({ claimedBy }) => claimedBy.replace(/^cluster:/, "")),
    };
  }

  private async setUp({ cluster, clusterPaused }: Given): Promise<void> {
    for (const [id] of cluster) {
      await this.create(id);
      await this.register(id);
    }

    for (const id of clusterPaused) await call(this.floor, { method: "PUT", url: `/clusters/${id}/paused`, payload: { paused: true } });
  }

  private tokenOf(cluster: string): string {
    return this.tokens.get(cluster) ?? NO_TOKEN;
  }
}

function seenOf(lastSeenAt: string | Date | null): Seen {
  return lastSeenAt === null ? "never" : { seenAt: (new Date(lastSeenAt).getTime() - NOW.getTime()) / MS_PER_MINUTE };
}

function isPaused({ paused, pausedAt }: ListedCluster): boolean {
  return paused === true || (pausedAt ?? null) !== null;
}
