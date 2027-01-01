// One replay: a run of a line whose first station is an agent's, its open visit and that visit's dispatch, a cluster agent, its pod and the floor's sweeper.
import type { FloorEvent, LineBody, StartRunInput, StationBody } from "@floor/store";
import { Dispatcher } from "../../apps/api/src/engine/dispatcher.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";
import { CLAIM_STALE_MS } from "../../packages/store/src/events.js";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import type { FloorBackend, ReplayedFloor } from "./given-up-floor.js";
import { ClusterAgent, LAUNCH_ERROR, type Launch } from "./given-up-worker.js";
import { factsOf, type ModelVisit } from "./given-up-facts.js";
import { isSilent } from "../dispatch/listed-facts.js";
import { LateReport } from "../agent-pods/walk-facts.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";

const LINE_ID = "replayed";

const NODES: LineBody["nodes"] = [{ id: "first", station: "first" }, { id: "done" }];
const EDGES: LineBody["edges"] = [{ from: "first", to: "done", on: "success" }];

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
const AGENT_EXITED = { kind: "lifecycle", phase: "agent", status: "succeeded", exitCode: 0 };

const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

export interface Given {
  visit: ModelVisit;
  /** The station writes to a repository, on a floor that cannot grant that. */
  withheld: boolean;
  standing: string | { queuedAfter: number };
  cancelled: boolean;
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

// The model has the first station produce a draft.
const STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "file" }] };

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
  private deadLetteredAtStart = 0;
  private readonly late = new LateReport<ModelVisit>(["one"]);

  private constructor(private readonly given: Given) {}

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
  }

  answer(launch: Launch): Promise<void> {
    return this.worker.answer(launch);
  }

  failForGood(): Promise<void> {
    return this.worker.failForGood(this.opened.dispatchId);
  }

  stopWorker(): void {
    this.worker.stop();
  }

  /** Longer than a claim stays fresh, which a cluster agent never renews. */
  claimAges(): void {
    this.clock = new Date(this.clock.getTime() + CLAIM_STALE_MS + MINUTE_MS);
  }

  async report(outcome: "success" | "failed"): Promise<void> {
    const { runs } = this.opened.floor.deps;
    const produced: Record<string, string> = outcome === "success" ? { draft: await this.storeDraft() } : {};

    const [run, visit] = await Promise.all([runs.get(this.opened.runId), runs.visit(this.opened.visitId)]);

    await runs.report(this.opened.visitId, { outcome, produced });
    // A report on a visit that is done changes nothing of it, so it is no late report.
    if (!visit!.report) this.late.note(run!, this.given.visit);
  }

  async cancel(): Promise<void> {
    await this.opened.floor.deps.runs.cancel(this.opened.runId, "by hand");
  }

  async agentEndsWithDraft(text: string): Promise<void> {
    await this.uploadDraft();
    await this.agentEnds(text);
  }

  /** The pod posts the agent's result and its exit to the sink, and the floor's dispatcher walks the report. */
  async agentEnds(text: string): Promise<void> {
    await this.post({ type: "result", result: text, total_cost_usd: 1.5, num_turns: 3 });
    await this.post(AGENT_EXITED);
    await this.walk();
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
    const result = await this.agentResult();
    const held = { run: run!, visit: visit!, station, events: posted, dispatch, now: this.clock, deadLettered, launched: this.worker.launched, agentEnded: result !== undefined };

    return {
      ...factsOf(this.given.visit, held),
      ...refusedFacts("one", run!),
      ...stopFacts("one", run!),
      ...this.late.facts(),
      ...this.workerFacts(),
      producedItem: Object.keys(visit!.report?.produced ?? {}).map((produced) => [this.given.visit, produced]),
      agentSilent: result !== undefined && isSilent(result) ? [this.given.visit] : [],
    };
  }

  private workerFacts() {
    const { stopped } = this.worker;

    return { stoppedWorker: stopped ? ["clusterAgent"] : [], dispatchWorker: stopped ? [] : ["clusterAgent"] };
  }

  /** The text of the agent's result as the floor recorded it; none where no agent ended. */
  private async agentResult(): Promise<string | undefined> {
    const record = await this.opened.floor.deps.records.latest(this.opened.visitId, "llm_call");

    return (record?.body as { text: string } | undefined)?.text;
  }

  private async storeDraft(): Promise<string> {
    const { hash } = await this.opened.floor.deps.blobs.put(Buffer.from("The draft."), "text/plain");

    return hash;
  }

  private async uploadDraft(): Promise<void> {
    const hash = await this.storeDraft();

    await this.post({ kind: "file", event: "produced.draft", uploaded: true, sha256: hash.replace("sha256-", "") });
  }

  private async post(body: object): Promise<void> {
    const { visitId, floor } = this.opened;
    const { config } = floor.deps;
    const token = mintVisitToken(visitId, new Date(this.clock.getTime() + DAY_MS), config.visitTokenSecret);

    await floor.server.inject({ method: "POST", url: `/station-runs/${visitId}/sink`, headers: { authorization: `Bearer ${token}` }, payload: body });
  }

  private async walk(): Promise<void> {
    const { runs, events, outside, schedules, clusters } = this.opened.floor.deps;
    const dispatcher = new Dispatcher({ runs, events, outside, schedules, clusters, claimedBy: "floor" });

    while ((await dispatcher.tick()) > 0);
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
      await this.answer("fails");
    }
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
