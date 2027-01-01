// One replay: an open agent visit and its dispatch, one worker and the floor's sweeper, on a clock of the replay's own.
import type { FloorEvent, LineBody } from "@floor/store";
import { tickDispatcherUntilIdle } from "../../apps/api/src/test-fixtures.js";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import type { FloorBackend, ReplayedFloor } from "../blobs/floor.js";
import { LateReport, modelOutcome, producedItems, walkEventFacts } from "../agent-pods/walk-facts.js";
import { serviceHeaders } from "../blobs/floor.js";
import { postReport } from "../agent-pods/post-report.js";
import { REPORTED, handle } from "../routing/stopping-queue.js";
import { factsOf, OPENED_AT, STEP_MS, type ModelVisit } from "./unclaimed-facts.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";

const WORKER = "worker";
const LINE_ID = "replayed";
const FOLLOWER_ID = "follower";
const HORIZON = 2;
const ONE_NODE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };
const EVERY_RUN = 10;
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
  settledReportLeft: string[];
}

export class UnclaimedReplay {
  private clock = OPENED_AT;
  private opened!: Opened;
  private claimLeft: boolean;
  private failBackLeft: boolean;
  private readonly late: LateReport<ModelVisit>;

  private constructor(private readonly given: Given) {
    this.claimLeft = given.claimLeft;
    this.failBackLeft = given.failBackLeft;
    this.late = new LateReport(given.settledReportLeft);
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

  /** The worker that holds a dispatch gives the visit up for good. */
  async giveUp(): Promise<void> {
    const { claimedAt, deadAt } = await this.dispatch();

    if (!claimedAt || deadAt) return;
    await this.opened.floor.deps.events.deadLetter(this.opened.dispatchId, "the launch is refused", WORKER);
    this.failBackLeft = false;
  }

  async report(outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const { runs } = this.opened.floor.deps;
    const [run, visit] = await Promise.all([runs.get(this.opened.runId), runs.visit(this.opened.visitId)]);

    await postReport(this.opened.floor, serviceHeaders(), this.opened.visitId, { outcome, produced });
    // The loop's handling of the report alone: a pass would sweep too, and the run's settling stays for a follower to hear.
    await handle(this.opened.floor.deps, REPORTED);
    // A report on a visit that is done changes nothing of it, so it is no late report.
    if (!visit!.report) this.late.note(run!, this.given.visit);
  }

  async cancel(): Promise<void> {
    await this.opened.floor.deps.runs.cancel(this.opened.runId, "by hand");
  }

  /** A line that starts on the settling of a run is put, and the floor's loop handles the events that wait. */
  async startFollower(): Promise<void> {
    const { runs, definitions } = this.opened.floor.deps;
    const run = await runs.get(this.opened.runId);

    if (!run!.finishedAt || !this.claimLeft) return;
    await definitions.put("line", FOLLOWER_ID, { ...ONE_NODE, start: { on: ["internal.run.settled"], args: {} } });
    await tickDispatcherUntilIdle(this.opened.floor.deps);
    this.claimLeft = false;
  }

  async sweep(): Promise<void> {
    const { runs, events } = this.opened.floor.deps;

    await new Sweeper({ runs, events, now: () => this.clock }).sweep();
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const { runs, events } = floor.deps;
    const [run, visit, visits, dispatch] = await Promise.all([runs.get(runId), runs.visit(visitId), runs.visits(runId), this.dispatch()]);
    const named = () => this.given.visit;
    const { items: everyRun } = await runs.list({}, { limit: EVERY_RUN });
    const followers = everyRun.filter((each) => each.lineId === FOLLOWER_ID);

    return {
      ...factsOf(this.given.visit, { run: run!, visit: visit!, dispatch, now: this.clock }),
      ...(await walkEventFacts(events, visits, "one", named)),
      producedItem: producedItems(visits, named),
      routingFollowerStarted: followers.map(() => ["one", modelOutcome(run!.outcome!)]),
      routingExtraLeft: this.claimLeft ? [true] : [],
      sweepFailBackLeft: this.failBackLeft ? [true] : [],
      ...refusedFacts("one", run!),
      ...stopFacts("one", run!),
      ...this.late.facts(),
    };
  }

  private async dispatch(): Promise<FloorEvent> {
    return (await this.opened.floor.deps.events.get(this.opened.dispatchId))!;
  }
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs, events } = floor.deps;

  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }] });
  await definitions.put("line", LINE_ID, ONE_NODE);
  const { run } = await runs.start({ lineId: LINE_ID, repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "first", 1);
  const dispatch = (await events.listByRun(run.id)).find((event) => event.name === "station_run.dispatch")!;

  return { floor, runId: run.id, visitId: visit.id, dispatchId: dispatch.id };
}
