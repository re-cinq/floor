// One replay of the sink: memory stores with one open visit of an agent station that produces the draft, and the real Sink that takes what its pod posts.
import { Sink } from "../../apps/api/src/engine/sink.js";
import { createMemoryStores, type MemoryStores } from "../../packages/store/src/memory-stores.js";
import type { LineBody, StationBody } from "../../packages/store/src/types.js";
import { EVENT_BODIES, UPLOADED_BYTES, type EventName } from "./sink-events.js";
import { factsOf, type ModelVisit } from "./sink-facts.js";

const LINE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };

const STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "file" }] };

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const CLUSTER = "replay-cluster-agent";

async function openVisit(stores: MemoryStores): Promise<string> {
  const definitions = stores.definitions();

  await Promise.all([definitions.put("line", "sample", LINE), definitions.put("station", "first", STATION), definitions.put("agent_definition", "drafter", AGENT)]);
  const { run } = await stores.runs().start({ lineId: "sample", repo: "r", startItems: {} });
  const { visit } = await stores.runs().openVisit(run.id, "first", 1);

  // The agent's pod is up: its cluster claimed the dispatch and acked it.
  const [dispatch] = await stores.events().claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: CLUSTER });

  await stores.events().ack(dispatch!.id, CLUSTER);

  return visit.id;
}

export class SinkReplay {
  private constructor(
    private readonly stores: MemoryStores,
    private readonly visitId: string,
    private readonly visit: ModelVisit,
    private readonly left: Set<EventName>,
  ) {}

  static async open(visit: ModelVisit, left: EventName[]): Promise<SinkReplay> {
    const stores = createMemoryStores();

    await stores.blobs().put(UPLOADED_BYTES, "text/plain");

    return new SinkReplay(stores, await openVisit(stores), visit, new Set(left));
  }

  async post(event: EventName): Promise<void> {
    const { stores } = this;
    const sink = new Sink({ runs: stores.runs(), records: stores.records(), blobs: stores.blobs(), events: stores.events(), definitions: stores.definitions(), now: stores.now });

    await sink.take(this.visitId, EVENT_BODIES[event]);
    this.left.delete(event);
  }

  async read() {
    const sinkEventLeft = [...this.left].map((event) => [this.visit, event]);

    return { ...(await factsOf(this.stores, this.visitId, this.visit)), sinkEventLeft };
  }
}
