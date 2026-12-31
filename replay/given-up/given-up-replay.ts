// One replay: a run of a line whose first station is an agent's, its open visit and that visit's dispatch, a cluster agent and the floor's sweeper.
import type { FloorEvent, LineBody, StartRunInput, StationBody } from "@floor/store";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import type { FloorBackend, ReplayedFloor } from "./given-up-floor.js";
import { ClusterAgent, LAUNCH_ERROR, type Failure } from "./given-up-worker.js";
import { factsOf, type ModelVisit } from "./given-up-facts.js";

const LINE_ID = "replayed";

const NODES: LineBody["nodes"] = [{ id: "first", station: "first" }, { id: "done" }];
const EDGES: LineBody["edges"] = [{ from: "first", to: "done", on: "success" }];

const STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

export interface Given {
  visit: ModelVisit;
  /** The station writes to a repository, on a floor that cannot grant that. */
  withheld: boolean;
  standing: string | { queuedAfter: number };
  cancelled: boolean;
  sweepFailBackLeft: boolean;
}

interface Opened {
  floor: ReplayedFloor;
  station: StationBody;
  runId: string;
  visitId: string;
  dispatchId: string;
}

interface Written {
  station: StationBody;
  args: LineBody["args"];
  startItems: StartRunInput["startItems"];
}

const REPO = "github.com/re-cinq/floor";

const PLAIN: Written = { station: STATION, args: {}, startItems: {} };

/** A station that needs write access to the run's repository. */
const WRITING: Written = {
  station: { ...STATION, needs: [{ name: "repo", kind: "git", access: "write" }] },
  args: { repo: { kind: "git" } },
  startItems: { repo: { kind: "git", ref: `${REPO}@main`, by: "start" } },
};

export class GivenUpReplay {
  private opened!: Opened;
  private worker!: ClusterAgent;
  private clock = new Date();
  private sweepFailBackLeft: boolean;
  private claimedOpen = false;
  private deadLetteredAtStart = 0;

  private constructor(private readonly given: Given) {
    this.sweepFailBackLeft = given.sweepFailBackLeft;
  }

  static async open(backend: FloorBackend, given: Given): Promise<GivenUpReplay> {
    const replay = new GivenUpReplay(given);
    const floor = await backend.empty(() => replay.clock);

    replay.opened = await openVisit(floor, given.withheld ? WRITING : PLAIN);
    replay.worker = new ClusterAgent(floor.server);
    await replay.failBefore();
    await replay.arrive();

    return replay;
  }

  async claim(): Promise<void> {
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    await this.worker.claim();
    this.claimedOpen ||= (await this.dispatch()).claimedAt !== null;
  }

  answer(failure: Failure): Promise<void> {
    return this.worker.answer(failure);
  }

  /** A launcher refuses only a visit it is asked to launch, which one the floor calls over never is. The model's one refusal for good is used up by the dead-letter it causes. */
  async giveUp(): Promise<void> {
    if (await this.worker.isOver(this.opened.visitId)) return;
    const before = this.worker.deadLettered;

    await this.worker.answer("for good");
    if (this.worker.deadLettered > before) this.sweepFailBackLeft = false;
  }

  async sweep(): Promise<void> {
    const { deps } = this.opened.floor;

    await new Sweeper({ runs: deps.runs, events: deps.events, now: () => this.clock }).sweep();
  }

  async read() {
    const { floor, station, runId, visitId } = this.opened;
    const { runs, events } = floor.deps;
    const [run, visit, posted, dispatch] = await Promise.all([runs.get(runId), runs.visit(visitId), events.listByRun(runId), this.dispatch()]);
    const deadLettered = this.worker.deadLettered + this.deadLetteredAtStart;
    const held = { run: run!, visit: visit!, station, events: posted, dispatch, now: this.clock, claimedOpen: this.claimedOpen, deadLettered, launched: this.worker.launched };

    return { ...factsOf(this.given.visit, held), sweepFailBackLeft: this.sweepFailBackLeft ? [true] : [] };
  }

  private async dispatch(): Promise<FloorEvent> {
    const { deps } = this.opened.floor;

    return (await deps.events.get(this.opened.dispatchId))!;
  }

  /** The dispatch has already failed as many launches as the start says. */
  private async failBefore(): Promise<void> {
    const { standing } = this.given;
    const failed = typeof standing === "string" ? 0 : standing.queuedAfter;

    for (let attempt = 0; attempt < failed; attempt += 1) {
      await this.claim();
      await this.answer("once");
    }

    this.claimedOpen = false;
  }

  /** What the start says of the dispatch and the run, reached the way the floor reaches it: claimed or dead-lettered, then cancelled. */
  private async arrive(): Promise<void> {
    if (this.given.standing === "claimed") await this.claim();
    if (this.given.standing === "dead") await this.deadLetter();
    const { deps } = this.opened.floor;

    if (this.given.cancelled) await deps.runs.cancel(this.opened.runId, "by hand");
  }

  private async deadLetter(): Promise<void> {
    const { deps } = this.opened.floor;

    await deps.events.deadLetter(this.opened.dispatchId, LAUNCH_ERROR);
    this.deadLetteredAtStart = 1;
  }
}

async function openVisit(floor: ReplayedFloor, { station, args, startItems }: Written): Promise<Opened> {
  const { definitions, runs, events } = floor.deps;

  await Promise.all([
    definitions.put("line", LINE_ID, { entry: "first", exit: "done", args, nodes: NODES, edges: EDGES }),
    definitions.put("station", "first", station),
    definitions.put("agent_definition", "drafter", AGENT),
  ]);
  const { run } = await runs.start({ lineId: LINE_ID, repo: REPO, startItems });
  const { visit } = await runs.openVisit(run.id, "first", 1);
  const enqueued = await events.listByRun(run.id);
  const dispatch = enqueued.find((event) => event.name === "station_run.dispatch")!;

  return { floor, station, runId: run.id, visitId: visit.id, dispatchId: dispatch.id };
}
