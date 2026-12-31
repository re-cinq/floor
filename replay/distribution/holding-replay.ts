// One replay of the world: memory stores with two clusters that hold the version that was put, the real dispatcher that takes what a cluster reports, and the store calls of a cluster's agent, all on a clock of the replay's own.
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { AGENT_DEFINITION_REPORTED } from "../../apps/api/src/engine/route.js";
import { AGENT_DEFINITION_CHANGED, clusterTag } from "../../packages/store/src/clusters.js";
import { OutsideEvents, SchedulesStore } from "@floor/store";
import { createMemoryStores, type MemoryStores } from "../../packages/store/src/memory-stores.js";
import { DEFINITION, HELD_BODY, KIND, REPORTED_BODIES, changesOf, clusterOf, factsOf, hashNamedBy, standingOf, versionOf, type ReportedBody } from "./holding-facts.js";

export type SeenAt = [string, { seenAt: number }];
export type ReportLeft = [string, ReportedBody];

const MINUTE_MS = 60_000;
const START_MS = Date.parse("2026-01-01T00:00:00Z");
const CLAIM_LIMIT = 10;
/** A failed event is due again only after a backoff, which the model has no step for: the agent claims with a clock a day ahead. */
const BACKOFF_OVER_MINUTE = 1_440;

const timeAt = (minute: number) => new Date(START_MS + minute * MINUTE_MS);

const minuteOf = (time: Date) => Math.round((time.getTime() - START_MS) / MINUTE_MS);

export class HoldingReplay {
  private constructor(
    private readonly stores: MemoryStores,
    private readonly minute: number,
    private reportsLeft: ReportLeft[],
  ) {}

  static async open(minute: number, seen: SeenAt[], reportsLeft: ReportLeft[]): Promise<HoldingReplay> {
    const stores = createMemoryStores({ now: () => timeAt(minute) });

    await Promise.all(seen.map(([cluster, { seenAt }]) => stores.clusters(() => timeAt(seenAt)).register(cluster, [clusterTag(cluster)])));
    await stores.definitions().put(KIND, DEFINITION, HELD_BODY);
    await Promise.all(seen.map(([cluster]) => stores.clusters().recordHolding(cluster, DEFINITION, HELD_BODY)));

    return new HoldingReplay(stores, minute, reportsLeft);
  }

  async report(cluster: string, body: ReportedBody): Promise<void> {
    const { stores } = this;

    await stores.events().enqueue({ name: AGENT_DEFINITION_REPORTED, payload: { clusterId: cluster, definitionId: DEFINITION, body: REPORTED_BODIES[body] } });
    await dispatcherOver(stores).tick();
    this.reportsLeft = this.reportsLeft.filter(([, left]) => left !== body);
  }

  async claim(cluster: string): Promise<void> {
    await this.stores.events(() => timeAt(BACKOFF_OVER_MINUTE)).claim({ names: [AGENT_DEFINITION_CHANGED], tags: [clusterTag(cluster)], limit: CLAIM_LIMIT, claimedBy: cluster });
  }

  async apply(cluster: string, version: number): Promise<void> {
    const change = await this.changeOf(cluster, version, ["claimed"]);

    if (!change) return;
    const latest = await this.stores.definitions().latest(KIND, DEFINITION);

    await this.stores.clusters().recordHolding(cluster, DEFINITION, latest!.body);
    await this.stores.events().ack(change.id, cluster);
  }

  async fail(cluster: string, version: number): Promise<void> {
    const change = await this.changeOf(cluster, version, ["claimed", "queued"]);

    if (!change) return;
    await this.stores.events().fail(change.id, "the cluster does not read the version back", cluster);
  }

  /** The agent registers once a minute, which is its own timer and nothing the floor refuses. */
  async register(cluster: string, minute: number): Promise<void> {
    const listed = await this.stores.clusters().list();
    const { lastSeenAt, tags } = listed.find(({ id }) => id === cluster)!;

    if (minuteOf(lastSeenAt!) === minute) return;
    await this.stores.clusters(() => timeAt(minute)).register(cluster, tags);
  }

  async read() {
    const listed = await this.stores.clusters().list();

    return {
      ...(await factsOf(this.stores)),
      now: [this.minute],
      cluster: listed.map(({ id, lastSeenAt }) => [id, { seenAt: minuteOf(lastSeenAt!) }]),
      unknownBodyReportLeft: this.reportsLeft,
    };
  }

  private async changeOf(cluster: string, version: number, standings: string[]) {
    const own = changesOf(this.stores).filter((change) => clusterOf(change) === cluster && standings.includes(standingOf(change)));
    const versions = await Promise.all(own.map((change) => versionOf(this.stores, hashNamedBy(change))));

    const position = versions.indexOf(version);

    return position < 0 ? undefined : own[position];
  }
}

/** A report starts no line and ticks no schedule; the two are built from the package the dispatcher takes them from. */
function dispatcherOver(stores: MemoryStores): Dispatcher {
  const [runs, events, definitions] = [stores.runs(), stores.events(), stores.definitions()];
  const outside = new OutsideEvents({ runs, events, definitions });
  const schedules = new SchedulesStore({ definitions, events, now: stores.now });

  return new Dispatcher({ runs, events, outside, schedules, clusters: stores.clusters(), claimedBy: "floor" });
}
