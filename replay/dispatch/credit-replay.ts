// One replay of the hold: a floor with three agent and service visits, the report that says the provider is out of credit, a cluster agent's claim, and a clock of its own.
import { isProviderOutOfCredit } from "../../packages/store/src/provider-credit.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { Visit as StoredVisit } from "../../packages/store/src/types.js";
import { postReport } from "../agent-pods/post-report.js";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { runEventsOf } from "./run-events.js";
import { stopFacts } from "./stop-facts.js";

const MINUTE_MS = 60_000;
/** How long the spec says a hold runs. */
const HOLD_MINUTES = 5;
const OUT_OF_CREDIT = "API Error: 400 Your credit balance is too low to access the Anthropic API.";

export type Visit = { stationRun: [run: string, station: string, round: number] };

const VISITS: Visit[] = [
  { stationRun: ["one", "replayed", 1] },
  { stationRun: ["two", "replayed", 1] },
  { stationRun: ["two", "served", 1] },
];

const STATIONS = {
  replayed: { kind: "agent" as const, agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] },
  served: { kind: "service" as const, outcomes: ["success"], needs: [], produces: [] },
};

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const keyOf = ({ stationRun }: Visit) => stationRun.join();

export class CreditReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private floor!: ReplayedFloor;
  private readonly runIds = new Map<string, string>();
  private readonly visitIds = new Map<string, string>();

  static async open(backend: FloorBackend): Promise<CreditReplay> {
    const replay = new CreditReplay();

    replay.floor = await backend.empty(() => replay.clock);
    await replay.openVisits();
    await replay.takeFirstDispatch();

    return replay;
  }

  private async openVisits(): Promise<void> {
    const { definitions, runs } = this.floor;

    await definitions.put("agent_definition", "drafter", AGENT);
    await definitions.put("station", "replayed", STATIONS.replayed);
    await definitions.put("station", "served", STATIONS.served);
    await definitions.put("line", "replayed", { entry: "replayed", exit: "done", args: {}, nodes: [{ id: "replayed", station: "replayed" }, { id: "served", station: "served" }, { id: "done" }], edges: [{ from: "replayed", to: "done", on: "success" }, { from: "served", to: "done", on: "success" }] });

    for (const visit of VISITS) {
      const [run, node, iteration] = visit.stationRun;
      const runId = this.runIds.get(run) ?? (await runs.start({ lineId: "replayed", repo: "r", startItems: {} })).run.id;

      this.runIds.set(run, runId);
      this.visitIds.set(keyOf(visit), (await runs.openVisit(runId, node, iteration)).visit.id);
    }
  }

  /** The dispatch of the first visit is claimed and acked, as a launch ends. */
  private async takeFirstDispatch(): Promise<void> {
    const { events } = this.floor;
    const [claimed] = await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "east" });

    await events.ack(claimed!.id, "east");
  }

  async claim(): Promise<void> {
    await call(this.floor, { method: "POST", url: "/events/claim", headers: { "x-floor-cluster": "east" }, payload: { tags: ["kind:agent", "cluster:east"], limit: 1 } });
  }

  async reportOutOfCredit(visit: Visit): Promise<void> {
    await postReport(this.floor, { authorization: `Bearer ${SERVICE_TOKEN}` }, this.visitIds.get(keyOf(visit))!, { outcome: "failed", error: OUT_OF_CREDIT });
    await this.floor.loop.pass();
  }

  fiveMinutesPass(): void {
    this.clock = new Date(this.clock.getTime() + HOLD_MINUTES * MINUTE_MS);
  }

  async read() {
    const held = await Promise.all(VISITS.map((visit) => this.visitHeld(visit)));
    const runs = await Promise.all([...this.runIds].map(async ([name, id]) => ({ name, run: (await this.floor.runs.get(id))!, events: await this.floor.events.listByRun(id) })));
    const aborts = held.filter(({ abort }) => abort !== undefined);

    return {
      run: runs.map(({ name, run }) => [name, run.lineId, run.outcome === null ? "open" : { settled: run.outcome }]),
      runEvent: runs.flatMap(({ name, events }) => runEventsOf(events).map(([, event]) => [name, event])),
      visit: held.map(({ visit, stored }) => [visit, stored.report?.outcome ?? "open"]),
      visitDispatch: held.map(({ visit, dispatch }) => [visit, standingOf(dispatch)]),
      routingClaimedOpen: held.filter(({ dispatch }) => dispatch.claimedBy !== null).map(({ visit }) => visit),
      dispatchClaim: held.filter(({ dispatch }) => standingOf(dispatch) === "claimed").map(({ visit }) => [visit, "clusterAgent"]),
      visitAbort: aborts.map(({ visit }) => visit),
      creditHeld: held.filter(({ dispatch }) => this.isHeld(dispatch)).map(({ visit }) => visit),
      routingStopDone: runs.flatMap(({ name, run }) => stopFacts(name, run).routingStopDone),
      failedLaunches: held.filter(({ dispatch }) => dispatch.attempts > 0).map(({ visit, dispatch }) => [visit, dispatch.attempts]),
      creditHold: held.some(({ stored }) => this.startedHold(stored)) ? [true] : [],
    };
  }

  private async visitHeld(visit: Visit) {
    const [run] = visit.stationRun;
    const id = this.visitIds.get(keyOf(visit))!;
    const posted = await this.floor.events.listByRun(this.runIds.get(run)!);
    const ofVisit = (name: string) => posted.find((event) => event.name === name && (event.payload as { visitId: string }).visitId === id);

    return { visit, stored: (await this.floor.runs.visit(id))!, dispatch: ofVisit("station_run.dispatch")!, abort: ofVisit("station_run.abort") };
  }

  /** A dispatch on the queue that no claim is given yet. */
  private isHeld(dispatch: FloorEvent): boolean {
    return standingOf(dispatch) === "queued" && dispatch.availableAt > this.clock;
  }

  /** The floor keeps no mark of a hold beside the queue's own rows, so the hold runs while the report that began it is young. */
  private startedHold({ report, finishedAt }: StoredVisit): boolean {
    return report !== null && isProviderOutOfCredit(report) && this.clock.getTime() - finishedAt!.getTime() < HOLD_MINUTES * MINUTE_MS;
  }
}

function standingOf({ deadAt, droppedAt, ackedAt, claimedAt }: FloorEvent): string {
  if (deadAt !== null) return "dead";
  if (droppedAt !== null) return "dropped";
  if (ackedAt !== null) return "acked";

  return claimedAt === null ? "queued" : "claimed";
}
