// One replay of the mints: a floor with a cluster on record, the tokens minted for it over the real routes, and which of them the floor's store still takes.
import { createHash } from "node:crypto";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import type { PgPool } from "@floor/store";
import { HTTP_CREATED, HTTP_OK } from "../../apps/api/src/http-status.js";
import { fetchThrough, passThrough } from "../cluster-agent/floor-http.js";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type Mint = "keepPrevious" | "revokePrevious";

const START = new Date("2026-01-01T00:00:00Z");
const TAGS = ["kind:agent"];
const MINUTE_MS = 60_000;

interface ListedCluster {
  id: string;
  lastSeenAt: string | Date | null;
}

interface Hashes {
  id: string;
  current?: string | null;
  previous?: string | null;
}

interface MemoryState {
  clusters: { id: string; tokenHash?: string; previousTokenHash?: string }[];
}

/** The token hashes the store keeps, which no route answers: asking one with a token would be using it. */
async function storedHashes(floor: ReplayedFloor): Promise<Hashes[]> {
  const { deps } = floor.clusters as unknown as { deps: { pool?: PgPool; state?: MemoryState } };
  const { pool, state } = deps;

  if (pool) return (await pool.query<Hashes>(`select id, token_hash as current, previous_token_hash as previous from clusters`)).rows;

  return memoryHashes(state!);
}

function memoryHashes({ clusters }: MemoryState): Hashes[] {
  return clusters.map(({ id, tokenHash, previousTokenHash }) => ({ id, current: tokenHash, previous: previousTokenHash }));
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");

export class MintsReplay {
  /** Every token ever answered for each cluster, in order: token n is the nth. */
  private readonly tokens = new Map<string, string[]>();

  private constructor(
    private readonly floor: ReplayedFloor,
    private asked: [string, Mint][],
  ) {}

  static async open(backend: FloorBackend, clusters: string[], ownTokens: string[], asked: [string, Mint][]): Promise<MintsReplay> {
    const replay = new MintsReplay(await backend.empty(() => START), asked);

    for (const id of clusters) await (ownTokens.includes(id) ? replay.createWithToken(id) : replay.registerWithServiceToken(id));

    return replay;
  }

  async mint(cluster: string, mint: Mint): Promise<void> {
    const payload = mint === "revokePrevious" ? { revokePrevious: true } : undefined;
    const { statusCode, result } = await call(this.floor, { method: "POST", url: `/clusters/${cluster}/token`, payload });

    if (statusCode !== HTTP_OK) return;
    this.answered(cluster, (result as { token: string }).token);
    const done = this.asked.findIndex(([id, how]) => id === cluster && how === mint);

    this.asked = this.asked.toSpliced(done, 1);
  }

  /** The cluster's agent signs a claim with its token number `count`; a token the floor no longer takes is turned away. */
  async use(cluster: string, count: number): Promise<void> {
    const token = this.tokens.get(cluster)?.[count - 1];

    if (!token) return;
    const client = createFloorClient({ url: "http://floor.test", token: serviceToken(token), fetchFn: fetchThrough(this.floor.server, () => passThrough) });

    const { events } = client;

    await events.claim({ tags: TAGS, limit: 1 }, cluster).catch(() => undefined);
  }

  async facts() {
    const { result } = await call(this.floor, { method: "GET", url: "/clusters" });
    const listed = result as ListedCluster[];
    const hashes = await storedHashes(this.floor);

    return {
      cluster: listed.map(({ id, lastSeenAt }) => [id, lastSeenAt === null ? "never" : { seenAt: Math.round((new Date(lastSeenAt).getTime() - START.getTime()) / MINUTE_MS) }]),
      clusterToken: hashes.flatMap((held) => this.numbersOf(held).map((number) => [held.id, number])),
      tokenMintAsked: this.asked,
    };
  }

  private numbersOf({ id, current, previous }: Hashes): number[] {
    const digests = (this.tokens.get(id) ?? []).map(digest);

    return [current, previous].filter((hash): hash is string => Boolean(hash)).map((hash) => digests.indexOf(hash) + 1);
  }

  private answered(cluster: string, token: string): void {
    this.tokens.set(cluster, [...(this.tokens.get(cluster) ?? []), token]);
  }

  private async registerWithServiceToken(id: string): Promise<void> {
    await call(this.floor, { method: "PUT", url: `/clusters/${id}`, payload: { tags: TAGS } });
  }

  private async createWithToken(id: string): Promise<void> {
    const { statusCode, result } = await call(this.floor, { method: "POST", url: "/clusters", payload: { id, tags: TAGS } });

    if (statusCode !== HTTP_CREATED) throw new Error(`cluster ${id} was not created: ${statusCode}`);
    this.answered(id, (result as { token: string }).token);
    // Sets the last-seen time the start says.
    await call(this.floor, { method: "PUT", url: `/clusters/${id}`, payload: { tags: TAGS } }, SERVICE_TOKEN);
  }
}
