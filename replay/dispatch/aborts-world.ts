// One agent visit on a floor of its own, whose dispatch and abort the workers of the replays claim through the real routes, on a clock that is moved past an abort's backoff.
import type { LineBody, StationBody } from "@floor/store";
import type { FloorEvent } from "../../packages/store/src/events.js";
import { serviceHeaders, type FloorBackend, type ReplayedFloor } from "../blobs/floor.js";

export type Visit = { stationRun: ["one", "replayed", number] };
export type Worker = "clusterAgent" | "otherClusterAgent" | "localAgents" | "service" | "otherService" | "unnamed";

interface Claimer {
  headers: Record<string, string>;
  tags: string[];
}

const DISPATCH = "station_run.dispatch";
const ABORT = "station_run.abort";
const LIMIT = 10;

const inCluster = (cluster: string): string[] => ["kind:agent", `cluster:${cluster}`];
const replica = (id: string): Claimer => ({ headers: { ...serviceHeaders(), "x-worker-id": id }, tags: ["station:replayed"] });
const namingCluster = (cluster: string): Claimer => ({ headers: { ...serviceHeaders(), "x-floor-cluster": cluster }, tags: inCluster(cluster) });

export class AbortWorld {
  private clock = new Date("2026-01-01T00:00:00Z");
  private floor!: ReplayedFloor;
  private runId = "";
  private visitId = "";
  private claimers!: Record<Worker, Claimer>;

  /** East and the local agents call with the service token and name their cluster, west with a token of its own, and one worker names no cluster. */
  static async open(backend: FloorBackend): Promise<AbortWorld> {
    const world = new AbortWorld();

    world.floor = await backend.empty(() => world.clock, 1);
    world.claimers = {
      clusterAgent: namingCluster("east"),
      otherClusterAgent: { headers: await world.clusterToken("west"), tags: inCluster("west") },
      localAgents: namingCluster("local"),
      service: replica("service-1"),
      otherService: replica("service-2"),
      unnamed: { headers: { ...serviceHeaders(), "x-worker-id": "w1" }, tags: ["kind:agent"] },
    };
    await world.openVisit();

    return world;
  }

  /** The worker claims the visit's dispatch and acks it, as a launch ends. */
  async takeDispatch(worker: Worker): Promise<void> {
    const id = await this.claim(worker, DISPATCH);

    await this.ack(worker, id!);
  }

  async report(): Promise<void> {
    const { runs } = this.floor.deps;

    await runs.report(this.visitId, { outcome: "success" });
  }

  async cancel(): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: `/assembly-runs/${this.runId}/cancel`, headers: serviceHeaders(), payload: { reason: "no longer needed" } });
  }

  /** The id of the visit's abort when the floor gives it to this worker. */
  async claimAbort(worker: Worker): Promise<string | undefined> {
    const abort = await this.event(ABORT);

    if (abort && abort.availableAt > this.clock) this.clock = abort.availableAt;

    return this.claim(worker, ABORT);
  }

  async ack(worker: Worker, id: string): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: `/events/${id}/ack`, headers: this.claimers[worker].headers });
  }

  async failBack(worker: Worker, id: string): Promise<void> {
    await this.floor.server.inject({ method: "POST", url: `/events/${id}/fail`, headers: this.claimers[worker].headers, payload: { error: "the Agent is not deleted", permanent: false } });
  }

  async read() {
    const [dispatch, abort, visit] = await Promise.all([this.event(DISPATCH), this.event(ABORT), this.standing()]);

    return { visit, dispatch: standingOf(dispatch!), claimed: dispatch!.claimedBy !== null, abort };
  }

  async run(): Promise<{ lineId: string; outcome: string | null; reason: string | null; events: FloorEvent[] }> {
    const { runs, events } = this.floor.deps;
    const [run, posted] = await Promise.all([runs.get(this.runId), events.listByRun(this.runId)]);

    return { lineId: run!.lineId, outcome: run!.outcome, reason: run!.reason, events: posted };
  }

  private async standing(): Promise<string> {
    const stored = await this.floor.deps.runs.visit(this.visitId);
    const outcome = stored!.report?.outcome;

    if (!outcome) return "open";

    return outcome === "success" ? "succeeded" : outcome;
  }

  private async event(name: string): Promise<FloorEvent | undefined> {
    const events = await this.floor.deps.events.listByRun(this.runId);

    return events.find((event) => event.name === name);
  }

  private async claim(worker: Worker, name: string): Promise<string | undefined> {
    const { headers, tags } = this.claimers[worker];
    const response = await this.floor.server.inject({ method: "POST", url: "/events/claim", headers, payload: { tags, limit: LIMIT } });
    const events = response.payload === "" ? [] : (JSON.parse(response.payload) as { id: string; name: string }[]);

    return events.find((event) => event.name === name)?.id;
  }

  /** Postgres keeps the clusters of the replay before, so each is removed before it is made. */
  private async clusterToken(id: string): Promise<Record<string, string>> {
    await this.floor.deps.clusters.remove(id);
    const response = await this.floor.server.inject({ method: "POST", url: "/clusters", headers: serviceHeaders(), payload: { id, tags: ["kind:agent"] } });
    const { token } = JSON.parse(response.payload) as { token: string };

    return { authorization: `Bearer ${token}` };
  }

  private async openVisit(): Promise<void> {
    const { definitions, runs } = this.floor.deps;
    const station: StationBody = { kind: "agent", agentDefinition: "replayed", outcomes: ["success"], needs: [], produces: [] };
    const line: LineBody = { entry: "work", exit: "done", args: {}, nodes: [{ id: "work", station: "replayed" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] };

    await definitions.put("agent_definition", "replayed", { settings: { model: "claude-x", prompt: "p", image: "img:1", timeoutMinutes: 20 } });
    await definitions.put("station", "replayed", station);
    await definitions.put("line", "replayed", line);
    const { run } = await runs.start({ lineId: "replayed", repo: "replayed", startItems: {} });

    this.runId = run.id;
    this.visitId = (await runs.openVisit(run.id, "work", 1)).visit.id;
  }
}

function standingOf({ ackedAt, deadAt, claimedAt }: FloorEvent): string {
  if (deadAt !== null) return "dead";
  if (ackedAt !== null) return "acked";

  return claimedAt === null ? "queued" : "claimed";
}
