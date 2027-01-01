// One replay of a service: a station built with the real SDK, which loops over the queue of a real floor, and what the floor holds of its dispatch and its visit.
import { expect, vi } from "vitest";
import { defineStation } from "../../packages/station/src/station.js";
import type { Report, RunningStation } from "../../packages/station/src/types.js";
import { CLAIM_STALE_MS, type FloorEvent } from "../../packages/store/src/events.js";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { ATTEMPTS_SPENT } from "./late-calls-facts.js";
import { runEventsOf } from "./run-events.js";
import { ServiceNetwork } from "./service-network.js";
import { stopFacts } from "./stop-facts.js";

const FLOOR_URL = "http://floor.test";
const STATION = "replayed";
const THROWN = "the handler broke";
const WAIT = { timeout: 5_000, interval: 2 };
/** Long enough for a station that still loops to have asked for its next claim many times. */
const QUIET_MS = 30;

export type Visit = { stationRun: ["one", "replayed", number] };

export interface Given {
  visit: Visit;
  standing: string;
  unlisted: boolean;
  cancelled: boolean;
}

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
}

export class ServicesReplay {
  private clock = new Date("2026-01-01T00:00:00Z");
  private opened!: Opened;
  private network!: ServiceNetwork;
  private station!: RunningStation;
  private handling: () => Report = () => ({ outcome: "success" });

  private constructor(private readonly given: Given) {}

  static async open(backend: FloorBackend, given: Given): Promise<ServicesReplay> {
    const replay = new ServicesReplay(given);

    await replay.begin(backend);

    return replay;
  }

  private async begin(backend: FloorBackend): Promise<void> {
    const floor = await backend.empty(() => this.clock);

    this.opened = await openVisit(floor);
    this.network = new ServiceNetwork(floor);
    vi.stubGlobal("fetch", this.network.fetch);
    await (this.given.standing === "acked" ? this.takeDispatch() : this.spendAttempts());
    if (this.given.cancelled) await this.cancel();
    this.station = defineStation(STATION, async () => this.handling(), { floorUrl: FLOOR_URL, token: SERVICE_TOKEN, idleMs: 1 });
  }

  /** The dispatch was claimed and acked by the service before the replay starts. */
  private async takeDispatch(): Promise<void> {
    const { events } = this.opened.floor;
    const [claimed] = await events.claim({ names: ["station_run.dispatch"], tags: [`station:${STATION}`], limit: 1, claimedBy: "replica" });

    await events.ack(claimed!.id, "replica");
  }

  /** The dispatch has already failed every attempt but those the model leaves it. */
  private async spendAttempts(): Promise<void> {
    const { events } = this.opened.floor;

    for (let attempt = 0; attempt < ATTEMPTS_SPENT; attempt += 1) {
      const { id, availableAt } = await this.dispatch();

      if (availableAt > this.clock) this.clock = availableAt;
      await events.claim({ names: ["station_run.dispatch"], tags: [`station:${STATION}`], limit: 1, claimedBy: "replica" });
      await events.fail(id, "the launch failed");
    }
  }

  private async cancel(): Promise<void> {
    await call(this.opened.floor, { method: "POST", url: `/assembly-runs/${this.opened.runId}/cancel`, payload: { reason: "by hand" } });
  }

  /** The station's next claim reaches the floor; a station that was told to stop asks for none. */
  async claim(): Promise<void> {
    if (this.network.briefHeld) return;
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    await this.letOneClaimThrough();
  }

  private async letOneClaimThrough(): Promise<void> {
    const before = this.network.claims;

    this.network.arm();
    await this.claimSettles(before);
    this.network.disarm();
  }

  private async claimSettles(before: number): Promise<void> {
    if (this.isStopped()) return pause();

    await vi.waitFor(() => expect(this.network.briefHeld || this.network.claims > before + 1).toBe(true), WAIT);
  }

  async handlerReturns(): Promise<void> {
    this.handling = () => ({ outcome: "success" });
    await this.finish(() => this.network.deliverBrief());
  }

  async handlerThrows(): Promise<void> {
    this.handling = () => {
      throw new Error(THROWN);
    };

    await this.finish(() => this.network.deliverBrief());
  }

  async handlerAnswersUnlisted(): Promise<void> {
    this.handling = () => ({ outcome: "unheard_of" });
    await this.finish(() => this.network.deliverBrief());
  }

  async losesFloor(): Promise<void> {
    await this.finish(() => this.network.loseBrief());
  }

  /** Lets the visit in hand go on and waits until the station has settled its dispatch. */
  private async finish(release: () => void): Promise<void> {
    if (!this.network.briefHeld) return;
    release();
    await vi.waitFor(async () => expect(await this.isSettled()).toBe(true), WAIT);
  }

  private async isSettled(): Promise<boolean> {
    const { claimedAt, ackedAt, deadAt } = await this.dispatch();

    return claimedAt === null || ackedAt !== null || deadAt !== null;
  }

  /** The station lets the visit in hand finish, so a stop while one is in hand is not waited for. */
  async stop(): Promise<void> {
    const stopping = this.station.stop();

    if (!this.network.briefHeld) await stopping;
  }

  async close(): Promise<void> {
    const stopping = this.station.stop();

    this.network.loseBrief();
    await stopping;
    vi.unstubAllGlobals();
  }

  /** The station's own flag, which it keeps private. */
  private isStopped(): boolean {
    return Reflect.get(this.station, "stopped") === true;
  }

  private async dispatch(): Promise<FloorEvent> {
    const posted = await this.opened.floor.events.listByRun(this.opened.runId);

    return posted.find((event) => event.name === "station_run.dispatch")!;
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const [run, visit, posted] = await Promise.all([floor.runs.get(runId), floor.runs.visit(visitId), floor.events.listByRun(runId)]);
    const dispatch = posted.find((event) => event.name === "station_run.dispatch")!;
    const call = this.given.visit;
    const aborts = posted.filter((event) => event.name === "station_run.abort");
    const spent = this.given.standing === "acked" ? 0 : ATTEMPTS_SPENT;

    return {
      run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: run!.outcome }]],
      ...stopFacts("one", run!),
      runEvent: runEventsOf(posted),
      visit: [[call, visitStateOf(visit!.report?.outcome)]],
      handlerThrew: [call].filter(() => visit!.report?.error === THROWN),
      ...dispatchFacts(call, dispatch, { spent: spent + this.network.deadLettered, now: this.clock }),
      visitAbort: aborts.map(() => call),
      abortAcked: aborts.filter((abort) => abort.ackedAt !== null).map(() => call),
      ...(this.isStopped() ? STOPPED : WORKING),
    };
  }
}

const WORKING = { dispatchWorker: ["service"], stoppedWorker: [] };
const STOPPED = { dispatchWorker: [], stoppedWorker: ["service"] };

function visitStateOf(outcome: string | undefined): string {
  if (outcome === undefined) return "open";

  return outcome === "success" ? "succeeded" : outcome;
}

function dispatchFacts(visit: Visit, dispatch: FloorEvent, { spent, now }: { spent: number; now: Date }) {
  const holds = standingOf(dispatch) === "claimed";
  const failed = dispatch.attempts - spent;

  return {
    visitDispatch: [[visit, standingOf(dispatch)]],
    routingClaimedOpen: [visit].filter(() => dispatch.claimedBy !== null),
    dispatchClaim: holds ? [[visit, "service"]] : [],
    staleClaim: [visit].filter(() => holds && now.getTime() - dispatch.claimedAt!.getTime() > CLAIM_STALE_MS),
    failedLaunches: failed > 0 ? [[visit, failed]] : [],
  };
}

const pause = () => new Promise<void>((passed) => setTimeout(passed, QUIET_MS));

function standingOf({ deadAt, ackedAt, droppedAt, claimedAt, attempts }: FloorEvent): string | { queuedAfter: number } {
  const settled = [["dead", deadAt], ["dropped", droppedAt], ["acked", ackedAt], ["claimed", claimedAt]] as const;
  const mark = settled.find(([, since]) => since !== null);

  if (mark) return mark[0];

  return attempts === ATTEMPTS_SPENT ? "queued" : { queuedAfter: attempts - ATTEMPTS_SPENT };
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs } = floor;

  await definitions.put("station", STATION, { kind: "service", outcomes: ["success", "failed", "elsewhere"], needs: [], produces: [] });
  // The model gives the station no edge, so the one edge here is on an outcome no step reports.
  await definitions.put("line", STATION, { entry: STATION, exit: "done", args: {}, nodes: [{ id: STATION, station: STATION }, { id: "done" }], edges: [{ from: STATION, to: "done", on: "elsewhere" }] });
  const { run } = await runs.start({ lineId: STATION, repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, STATION, 1);

  return { floor, runId: run.id, visitId: visit.id };
}
