// The floor with one visit of the desk station dispatched and the agent of cluster "internal", which calls it over the real routes with its own token or with the service token.
import { AGENT_DEFINITION_CHANGED, type FloorEvent, type LineBody, type StationBody } from "@floor/store";
import { DISPATCH_EVENT } from "../../packages/assembly-lines/src/event-names.js";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export const CLUSTER = "internal";
export const DEFINITION = "shared";
export const START_MS = Date.parse("2026-01-01T00:00:00Z");

const TAGS = ["kind:agent"];
const CLAIM_LIMIT = 10;
const ANSWERED = 200;
// Past the backoff of a first failure, and well inside the visit's deadline.
const BACKOFF_OVER_MS = 120_000;

const LINE: LineBody = { entry: "desk", exit: "done", args: {}, nodes: [{ id: "desk", station: "desk" }, { id: "done" }], edges: [{ from: "desk", to: "done", on: "success" }] };

const STATION: StationBody = { kind: "agent", agentDefinition: DEFINITION, outcomes: ["success"], needs: [], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 60 } };

export type ModelVisit = { stationRun: [string, string, number] };

/** How an agent signs its calls, for a floor that has no cluster on record yet. */
export type Credential = (floor: ReplayedFloor) => Promise<Record<string, string>>;

export type Claimed = Pick<FloorEvent, "id" | "name">;

interface Request {
  method: "GET" | "POST" | "PUT";
  url: string;
  payload?: object;
}

export class ClusterAgent {
  private constructor(
    readonly floor: ReplayedFloor,
    private readonly headers: Record<string, string>,
    private readonly clock: { now: number },
    readonly runId: string,
  ) {}

  /** The cluster is on record and registered, and the visit's dispatch waits on the queue. */
  static async open(backend: FloorBackend, credential: Credential): Promise<ClusterAgent> {
    const clock = { now: START_MS };
    const floor = await backend.empty(() => new Date(clock.now));
    const { definitions, runs, loop } = floor;

    await Promise.all([definitions.put("line", "desk", LINE), definitions.put("station", "desk", STATION), definitions.put("agent_definition", DEFINITION, AGENT)]);
    const { run } = await runs.start({ lineId: "desk", repo: "github.com/re-cinq/floor", startItems: {} });

    await loop.pass();
    const agent = new ClusterAgent(floor, await credential(floor), clock, run.id);

    await agent.send({ method: "PUT", url: `/clusters/${CLUSTER}`, payload: { tags: TAGS } });

    return agent;
  }

  get onOwnToken(): boolean {
    return !("x-floor-cluster" in this.headers);
  }

  async send(request: Request) {
    const { server } = this.floor;
    const response = await server.inject({ ...request, headers: this.headers });

    return { statusCode: response.statusCode, result: response.result as unknown };
  }

  /** What one claim with these tags beside the agent's own kind is given. */
  async claim(...ownTags: string[]): Promise<Claimed[]> {
    const { result } = await this.send({ method: "POST", url: "/events/claim", payload: { tags: [...TAGS, ...ownTags], limit: CLAIM_LIMIT } });

    return (result ?? []) as Claimed[];
  }

  async readsBrief(): Promise<boolean> {
    const visit = (await this.floor.runs.visits(this.runId))[0]!;
    const { statusCode } = await this.send({ method: "GET", url: `/station-runs/${visit.id}/brief` });

    return statusCode === ANSWERED;
  }

  async settle(eventId: string, how: "ack" | "fail"): Promise<void> {
    const payload = how === "fail" ? { error: "the cluster does not read the version back", permanent: false } : undefined;

    await this.send({ method: "POST", url: `/events/${eventId}/${how}`, payload });
  }

  /** Reports that the cluster holds the latest version, which the floor records on its next pass. */
  async reportsLatest(): Promise<void> {
    const { definitions, loop } = this.floor;
    const latest = await definitions.latest("agent_definition", DEFINITION);

    await this.send({ method: "POST", url: "/events", payload: { name: "agent_definition.reported", payload: { clusterId: CLUSTER, definitionId: DEFINITION, body: latest!.body } } });
    await loop.pass();
  }

  async pauses(): Promise<void> {
    await this.asService({ method: "PUT", url: `/clusters/${CLUSTER}/paused`, payload: { paused: true } });
  }

  async isPutBack(): Promise<void> {
    await this.asService({ method: "PUT", url: `/clusters/${CLUSTER}/paused`, payload: { paused: false } });
  }

  async cancelsRun(): Promise<void> {
    await this.asService({ method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "no longer needed" } });
  }

  private async asService(request: Request): Promise<void> {
    await call(this.floor, request);
  }

  backoffPasses(): void {
    this.clock.now += BACKOFF_OVER_MS;
  }

  async dispatches(): Promise<FloorEvent[]> {
    const events = await this.floor.events.listByRun(this.runId);

    return events.filter(({ name }) => name === DISPATCH_EVENT);
  }

  async changes(): Promise<FloorEvent[]> {
    const feed = await this.floor.events.feed({ name: AGENT_DEFINITION_CHANGED, limit: CLAIM_LIMIT });

    return feed.items;
  }
}

export const ownToken: Credential = async (floor) => {
  const { result } = await call(floor, { method: "POST", url: "/clusters", payload: { id: CLUSTER, tags: TAGS } });
  const { token } = result as { token: string };

  return { authorization: `Bearer ${token}` };
};

export const serviceToken: Credential = async () => ({ authorization: `Bearer ${SERVICE_TOKEN}`, "x-floor-cluster": CLUSTER, "x-worker-id": "replay-cluster-agent" });
