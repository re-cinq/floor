// One replay of the world: a cluster created with two tags and a token of its own, on the real routes. Its agent registers with that token, and a service removes it.
import { HTTP_CREATED, HTTP_NO_CONTENT, HTTP_OK } from "../../apps/api/src/http-status.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

export type Reach = "created" | "fewer";

interface ListedCluster {
  id: string;
  tags: string[];
  lastSeenAt: string | null;
  ownToken: boolean;
}

const CLUSTER = "internal";
const TAGS: Record<Reach, string[]> = { created: ["kind:agent", "team:blue"], fewer: ["kind:agent"] };
const MINUTE_MS = 60_000;
const START_MS = Date.parse("2026-01-01T00:00:00Z");

export class RegisteringReplay {
  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly minute: number,
    private readonly token: string,
    private removalsAsked: string[],
  ) {}

  static async open(backend: FloorBackend, minute: number, removalsAsked: string[]): Promise<RegisteringReplay> {
    const floor = await backend.empty(() => new Date(START_MS + minute * MINUTE_MS), 1);

    // The Postgres floor of a replay keeps its clusters from one start to the next.
    await floor.server.inject({ method: "DELETE", url: `/clusters/${CLUSTER}`, headers: serviceHeaders() });
    const created = await floor.server.inject({ method: "POST", url: "/clusters", headers: serviceHeaders(), payload: { id: CLUSTER, tags: TAGS.created } });
    const { token } = created.result as { token: string };
    const replay = new RegisteringReplay(floor, minute, token, removalsAsked);

    // Sets the last-seen time the start says.
    if (created.statusCode === HTTP_CREATED) await replay.register(CLUSTER, "created");

    return replay;
  }

  async register(cluster: string, reach: Reach): Promise<void> {
    await this.floor.server.inject({ method: "PUT", url: `/clusters/${cluster}`, headers: { authorization: `Bearer ${this.token}` }, payload: { tags: TAGS[reach] } });
  }

  async remove(cluster: string): Promise<void> {
    const { statusCode } = await this.floor.server.inject({ method: "DELETE", url: `/clusters/${cluster}`, headers: serviceHeaders() });

    if (statusCode === HTTP_NO_CONTENT) this.removalsAsked = this.removalsAsked.filter((asked) => asked !== cluster);
  }

  async facts() {
    const response = await this.floor.server.inject({ method: "GET", url: "/clusters", headers: serviceHeaders() });
    const listed = response.statusCode === HTTP_OK ? (response.result as ListedCluster[]) : [];
    const ofToken = listed.filter(({ ownToken }) => ownToken);

    return {
      now: [this.minute],
      cluster: listed.map(({ id, lastSeenAt }) => [id, seen(lastSeenAt)]),
      clusterToken: ofToken.map(({ id }) => [id, 1]),
      clusterTags: ofToken.map(({ id, tags }) => [id, reachOf(tags)]),
      clusterRemovalAsked: this.removalsAsked,
    };
  }
}

function seen(lastSeenAt: string | Date | null) {
  return lastSeenAt === null ? "never" : { seenAt: Math.round((new Date(lastSeenAt).getTime() - START_MS) / MINUTE_MS) };
}

function reachOf(tags: string[]): string {
  const named = Object.entries(TAGS).find(([, expected]) => [...tags].sort().join() === expected.join());

  return named ? named[0] : tags.join();
}
