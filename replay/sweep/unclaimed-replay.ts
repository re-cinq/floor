// One replay: an open agent visit and its dispatch, one worker and the floor's sweeper, on a clock of the replay's own.
import type { FloorEvent } from "@floor/store";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import type { FloorBackend, ReplayedFloor } from "../blobs/floor.js";
import { factsOf, OPENED_AT, STEP_MS, type ModelVisit } from "./unclaimed-facts.js";

const WORKER = "worker";
const LINE_ID = "replayed";
const HORIZON = 2;
const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 150 } };

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
  dispatchId: string;
}

export interface Given {
  visit: ModelVisit;
  claimLeft: boolean;
  failBackLeft: boolean;
}

export class UnclaimedReplay {
  private clock = OPENED_AT;
  private opened!: Opened;
  private claimLeft: boolean;
  private failBackLeft: boolean;

  private constructor(private readonly given: Given) {
    this.claimLeft = given.claimLeft;
    this.failBackLeft = given.failBackLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<UnclaimedReplay> {
    const replay = new UnclaimedReplay(given);

    replay.opened = await openVisit(await backend.empty(() => replay.clock, 0));

    return replay;
  }

  /** The clock stops at the horizon of the model. */
  async tick(): Promise<void> {
    if (this.clock.getTime() >= OPENED_AT.getTime() + HORIZON * STEP_MS) return;
    this.clock = new Date(this.clock.getTime() + STEP_MS);
  }

  async claim(): Promise<void> {
    const { events } = this.opened.floor.deps;
    const { name, tags } = await this.dispatch();
    const claimed = await events.claim({ names: [name], tags, limit: 1, claimedBy: WORKER });

    if (claimed.length > 0) this.claimLeft = false;
  }

  /** A worker fails back only a dispatch it holds. */
  async failBack(): Promise<void> {
    const { claimedAt, deadAt } = await this.dispatch();

    if (!claimedAt || deadAt) return;
    await this.opened.floor.deps.events.fail(this.opened.dispatchId, "the launch failed", WORKER);
    this.failBackLeft = false;
  }

  async sweep(): Promise<void> {
    const { runs, events } = this.opened.floor.deps;

    await new Sweeper({ runs, events, now: () => this.clock }).sweep();
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const { runs } = floor.deps;
    const [run, visit, dispatch] = await Promise.all([runs.get(runId), runs.visit(visitId), this.dispatch()]);

    return {
      ...factsOf(this.given.visit, { run: run!, visit: visit!, dispatch, now: this.clock }),
      routingExtraLeft: this.claimLeft ? [true] : [],
      sweepFailBackLeft: this.failBackLeft ? [true] : [],
    };
  }

  private async dispatch(): Promise<FloorEvent> {
    return (await this.opened.floor.deps.events.get(this.opened.dispatchId))!;
  }
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs, events } = floor.deps;

  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] });
  await definitions.put("line", LINE_ID, { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: LINE_ID, repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "first", 1);
  const dispatch = (await events.listByRun(run.id)).find((event) => event.name === "station_run.dispatch")!;

  return { floor, runId: run.id, visitId: visit.id, dispatchId: dispatch.id };
}
