// The floor, clusters and agents of a secrets replay, and the steps a person, an operator and an agent take on them.
import { repositorySecretName } from "../../apps/api/src/repository-secret.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { SecretsAgent } from "./secrets-agent.js";
import { MANAGED_BY_LABEL, SecretsKube } from "./secrets-kube.js";

export const SHOP_REPO = "github.com/re-cinq/shop";
export const KEY = "npm-token";
export const SECRET = repositorySecretName(SHOP_REPO);
export const BASE = Date.parse("2026-01-01T00:00:00Z");
export const MS_PER_MINUTE = 60_000;
export const DAY_AND_ON = 86_400_001;
const HORIZON = 6;
const TAGS = ["kind:agent"];
const STATUS_OK = 200;

export interface ClusterStart {
  id: string;
  seenAt: number;
}

export class SecretsFloor {
  private minute = 0;
  private days = 0;
  /** While set, the floor reads as on the first day: a read that expires nothing. */
  private frozen = false;
  private opened!: ReplayedFloor;
  readonly agents = new Map<string, SecretsAgent>();
  private readonly tokens = new Map<string, string>();

  get floor(): ReplayedFloor {
    return this.opened;
  }

  get clusterMinute(): number {
    return this.minute;
  }

  readonly time = () => new Date(this.frozen ? BASE : BASE + this.minute * MS_PER_MINUTE + this.days * DAY_AND_ON);

  static async open(backend: FloorBackend, now: number, clusters: ClusterStart[]): Promise<SecretsFloor> {
    const world = new SecretsFloor();

    world.opened = await backend.empty(world.time);

    for (const cluster of clusters) await world.add(cluster);
    world.minute = now;

    return world;
  }

  kubeOf(id: string): SecretsKube {
    return this.agents.get(id)!.kube;
  }

  keyIdOf(id: string): string {
    return this.agents.get(id)!.keyId;
  }

  private async add({ id, seenAt }: ClusterStart): Promise<void> {
    this.minute = seenAt;
    const { result } = await call(this.floor, { method: "POST", url: "/clusters", payload: { id, tags: TAGS } });
    const { token } = result as { token: string };

    await call(this.floor, { method: "PUT", url: `/clusters/${id}`, payload: { tags: TAGS } }, token);
    this.agents.set(id, new SecretsAgent(this.floor, new SecretsKube(() => this.time().getTime()), id, token));
    this.tokens.set(id, token);
  }

  /** A Secret of the repository's name that someone else made in the cluster. */
  makeOfOthers(id: string): void {
    this.kubeOf(id).put("secrets", { metadata: { name: SECRET, labels: { [MANAGED_BY_LABEL]: "someone" } }, type: "Opaque", data: {} });
  }

  passTime(): void {
    this.minute = Math.min(this.minute + 1, HORIZON);
  }

  passDay(): void {
    this.days += 1;
  }

  async register(id: string): Promise<void> {
    const token = this.tokens.get(id);

    if (token) await call(this.floor, { method: "PUT", url: `/clusters/${id}`, payload: { tags: TAGS } }, token);
  }

  /** The agent of a cluster that is live: one that is away runs nothing. */
  async running(id: string): Promise<SecretsAgent | undefined> {
    const cluster = (await this.floor.clusters.list()).find((each) => each.id === id);

    return cluster?.live ? this.agents.get(id) : undefined;
  }

  async setKey(): Promise<void> {
    await call(this.floor, { method: "PUT", url: `/repository-secrets/keys/${KEY}`, payload: { repo: SHOP_REPO, value: "s3cret" } });
  }

  async deleteKey(): Promise<void> {
    await call(this.floor, { method: "DELETE", url: `/repository-secrets/keys/${KEY}?repo=${encodeURIComponent(SHOP_REPO)}` });
  }

  async removeCluster(id: string): Promise<void> {
    await call(this.floor, { method: "DELETE", url: `/clusters/${id}` });
  }

  /** The operator revokes the token and gives the agent the new one. */
  async revokeToken(id: string): Promise<void> {
    const { statusCode, result } = await call(this.floor, { method: "POST", url: `/clusters/${id}/token`, payload: { revokePrevious: true } });

    if (statusCode !== STATUS_OK) return;
    const { token } = result as { token: string };

    this.tokens.set(id, token);
    this.agents.get(id)!.use(token);
  }

  /** Reads what the store holds without expiring a set that waited a day. */
  async peek<Value>(read: () => Promise<Value>): Promise<Value> {
    this.frozen = true;
    const value = await read();

    this.frozen = false;

    return value;
  }
}
