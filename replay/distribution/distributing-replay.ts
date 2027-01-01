// One replay of a definition on its way to the clusters: the floor, and for each cluster the real cluster agent over an in-memory Kubernetes of its own.
import { AGENT_DEFINITION_CHANGED, type FloorEvent } from "@floor/store";
import { ClusterAgentProcess, type HeldEvent } from "../cluster-agent/cluster-agent.js";
import { claimingNothing, isRecipes, withholdingRegistration, type Intercept } from "../cluster-agent/floor-http.js";
import { MemoryKube } from "../cluster-agent/memory-kube.js";
import { HTTP_CREATED, HTTP_OK } from "../../apps/api/src/http-status.js";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export const DEFINITION = "shared";

const KIND = "agent_definition";
const MINUTE_MS = 60_000;
const START_MS = Date.parse("2026-01-01T00:00:00Z");
/** A failed event is due again only after a backoff, which the model has no step for: the agent claims a day ahead. */
const BACKOFF_OVER_MS = 86_400_000;
const FEED_LIMIT = 10;
const FORBIDDEN = 403;
const SERVER_ERROR = 500;
const TAGS = ["kind:agent"];

const bodyAt = (version: number) => ({ settings: { model: "claude-sonnet-5-6", prompt: `Draft version ${version}.`, image: "img:1", timeoutMinutes: 60 } });

const failingRead: Intercept = async (request, send) => (isRecipes(request) ? new Response("the floor is out", { status: SERVER_ERROR }) : send(request));

export interface DistributingStart {
  now: number[];
  clusters: [string, "never" | { seenAt: number }][];
  ownTokens: string[];
  toCreate: string[];
  latest: number | null;
  holding: string[];
  changed: string[];
  putAsked: string[];
  local: string[];
}

interface Cluster {
  token: string;
  kube: MemoryKube;
  /** The agent that started the cluster's replay, and one more for each claim made while another waits in a tick. */
  agents: ClusterAgentProcess[];
  held: HeldEvent[];
}

interface ListedCluster {
  id: string;
  lastSeenAt: string | Date | null;
  ownToken: boolean;
}

export class DistributingReplay {
  private readonly clusters = new Map<string, Cluster>();
  private putAsked: string[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly clock: { now: number },
    private readonly start: DistributingStart,
  ) {}

  static async open(backend: FloorBackend, start: DistributingStart): Promise<DistributingReplay> {
    const clock = { now: START_MS };
    const floor = await backend.empty(() => new Date(clock.now));
    const replay = new DistributingReplay(floor, clock, start);

    await replay.arrange();

    return replay;
  }

  async stop(): Promise<void> {
    for (const { agents, held } of this.clusters.values()) {
      await Promise.all(held.map(({ release }) => release()));
      await Promise.all(agents.map((agent) => agent.stop()));
    }
  }

  /** An agent of the cluster claims what waits for it, and stops before it reads what to apply; without recipes, before its fail. */
  async claim(clusterId: string): Promise<void> {
    const cluster = this.clusters.get(clusterId);

    if (!cluster) return;
    const before = this.clock.now;
    const agent = this.agentOf(clusterId, cluster);

    this.clock.now = before + BACKOFF_OVER_MS;
    cluster.held.push(...(await agent.tickHolding(this.start.local.includes(clusterId) ? ({ path }) => path.endsWith("/fail") : isRecipes, withholdingRegistration)));
    this.clock.now = before;
    cluster.agents.push(agent);
  }

  /** The agent goes on with the event of this version: it applies the latest and acks, or acks a definition that is gone. */
  async answer(clusterId: string, version: number): Promise<void> {
    await (await this.take(clusterId, version))?.release();
    await this.floor.loop.pass();
  }

  /** The agent goes on and fails the event: its cluster refuses the recipe, or, with no definition to apply, the floor cannot be read. */
  async fail(clusterId: string, version: number): Promise<void> {
    const cluster = this.clusters.get(clusterId);
    const held = await this.take(clusterId, version);

    if (!cluster || !held) return;
    const gone = !(await this.floor.definitions.latest(KIND, DEFINITION));

    cluster.kube.refuse("create", "stations", FORBIDDEN);
    await held.release(gone ? failingRead : undefined);
    cluster.kube.allow("create", "stations");
  }

  async put(definition: string): Promise<void> {
    const version = (await this.floor.definitions.versions(KIND, definition)).length + 1;
    const { statusCode } = await call(this.floor, { method: "PUT", url: `/agent-definitions/${definition}`, payload: bodyAt(version) });

    if (statusCode === HTTP_OK) this.putAsked = this.putAsked.filter((asked) => asked !== definition);
  }

  /** A cluster agent starts for an id the floor does not know, and registers it with the service token. */
  async registerUnknown(clusterId: string): Promise<void> {
    if (this.clusters.has(clusterId)) return;
    await this.cluster(clusterId, SERVICE_TOKEN).agents[0]!.tick(claimingNothing);
  }

  async facts() {
    const { floor, start } = this;
    const { result } = await call(floor, { method: "GET", url: "/clusters" });
    const listed = result as ListedCluster[];
    const ids = listed.map(({ id }) => id);
    const [versions, latest, changes, holdings] = await Promise.all([floor.definitions.versions(KIND, DEFINITION), floor.definitions.latest(KIND, DEFINITION), floor.events.feed({ name: AGENT_DEFINITION_CHANGED, limit: FEED_LIMIT }), floor.clusters.holdings(DEFINITION)]);

    return {
      now: start.now.map(() => Math.round((this.clock.now - START_MS) / MINUTE_MS)),
      cluster: listed.map(({ id, lastSeenAt }) => [id, seen(lastSeenAt)]),
      clusterToken: listed.filter(({ ownToken }) => ownToken).map(({ id }) => [id, 1]),
      clusterToCreate: start.toCreate.filter((id) => !ids.includes(id)),
      definitionLatest: latest ? [[DEFINITION, numberOf(versions, latest.hash)]] : [],
      definitionChange: changes.items.map((event) => [DEFINITION, clusterOf(event), numberOf(versions, (event.payload as { hash: string }).hash), standingOf(event)]),
      clusterHolds: holdings.map(({ clusterId, hash }) => [clusterId, DEFINITION, numberOf(versions, hash)]),
      distributionPutAsked: this.putAsked,
      localAgents: start.local.filter((id) => ids.includes(id)),
    };
  }

  private async take(clusterId: string, version: number): Promise<HeldEvent | undefined> {
    const cluster = this.clusters.get(clusterId);
    const versions = await this.floor.definitions.versions(KIND, DEFINITION);
    const held = cluster?.held.find(({ payload }) => numberOf(versions, payload.hash as string) === version);

    if (cluster) cluster.held = cluster.held.filter((each) => each !== held);

    return held;
  }

  /** An agent of the cluster that waits in no tick. */
  private agentOf(clusterId: string, cluster: Cluster): ClusterAgentProcess {
    return cluster.held.length === 0 ? cluster.agents.at(-1)! : this.process(clusterId, cluster);
  }

  private process(clusterId: string, { token, kube }: Pick<Cluster, "token" | "kube">): ClusterAgentProcess {
    return new ClusterAgentProcess({ server: this.floor.server, kube, clusterId, token, now: () => this.clock.now, holdsRecipes: !this.start.local.includes(clusterId) });
  }

  private cluster(clusterId: string, token: string): Cluster {
    const kube = new MemoryKube(() => this.clock.now);
    const cluster: Cluster = { token, kube, agents: [], held: [] };

    cluster.agents.push(this.process(clusterId, cluster));
    this.clusters.set(clusterId, cluster);

    return cluster;
  }

  /** The definition is put while no cluster is on record, so nothing is queued but what a registration finds missing. */
  private async arrange(): Promise<void> {
    const { floor, start } = this;

    this.putAsked = start.putAsked;
    await floor.definitions.put(KIND, DEFINITION, bodyAt(1));
    for (const [clusterId] of start.clusters) await this.onRecord(clusterId);
    for (const clusterId of start.holding) await this.holds(clusterId);
    for (const [clusterId, seenAt] of start.clusters) await this.registered(clusterId, seenAt);
    if (start.latest === null) await call(floor, { method: "DELETE", url: `/agent-definitions/${DEFINITION}` });
  }

  private async onRecord(clusterId: string): Promise<void> {
    if (!this.start.ownTokens.includes(clusterId)) return void this.cluster(clusterId, SERVICE_TOKEN);
    const { statusCode, result } = await call(this.floor, { method: "POST", url: "/clusters", payload: { id: clusterId, tags: TAGS } });

    if (statusCode !== HTTP_CREATED) throw new Error(`cluster ${clusterId} was not created: ${statusCode}`);
    this.cluster(clusterId, (result as { token: string }).token);
  }

  private async registered(clusterId: string, seenAt: "never" | { seenAt: number }): Promise<void> {
    if (seenAt === "never") return;
    await this.clusters.get(clusterId)!.agents[0]!.tick(claimingNothing);
  }

  private async holds(clusterId: string): Promise<void> {
    const agent = this.clusters.get(clusterId)!.agents[0]!;
    const { result } = await call(this.floor, { method: "GET", url: `/agent-definitions/${DEFINITION}/recipes` });

    await agent.recipes.hold(result as Parameters<typeof agent.recipes.hold>[0]);
    await agent.reportHeld(DEFINITION);
    await this.floor.loop.pass();
  }
}

// The versions are listed newest first, so the oldest is number 1.
const numberOf = (versions: { hash: string }[], hash: string) => versions.length - versions.findIndex((version) => version.hash === hash);

const seen = (lastSeenAt: string | Date | null) => (lastSeenAt === null ? "never" : { seenAt: Math.round((new Date(lastSeenAt).getTime() - START_MS) / MINUTE_MS) });

const clusterOf = ({ tags }: FloorEvent) => tags[0]!.slice("cluster:".length);

function standingOf({ ackedAt, deadAt, droppedAt, claimedAt }: FloorEvent): string {
  if (deadAt || droppedAt) return "dead";
  if (ackedAt) return "acked";

  return claimedAt ? "claimed" : "queued";
}
