// One replay of the fallback: a floor on a fixed clock with one open visit of an agent that names a fallback, the pods of its two runs posting their ends to the real sink route, and the run walking on.
import type { LineBody, StationBody } from "@floor/store";
import { SERVICE_TOKEN, call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { factsOf, type ModelVisit } from "./fallback-facts.js";
import { postReport } from "./post-report.js";
import { LateReport } from "./walk-facts.js";
import { refusedFacts, stopFacts } from "../dispatch/stop-facts.js";

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: {},
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
  ],
};

const AGENT_STATION: StationBody = { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "file" }, { name: "notes", kind: "value" }] };

const SERVICE_STATION: StationBody = { kind: "service", outcomes: ["success"], needs: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }], produces: [] };

const AGENT = { settings: { model: "claude-sonnet-5-6", modelFallback: "gemini-3.1-flash-lite", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

const AGENT_FAILED = { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 };

const FIRST_POD = "agent-job-drafter";

const FALLBACK_POD = "agent-job-drafter-fallback";

const TAKEN = 204;

const CLUSTER = "replay-cluster-agent";

const OTHER_PHASE_FAILED = { kind: "lifecycle", phase: "clone", status: "failed", exitCode: 1 };

const NOW = () => new Date("2026-01-01T00:00:00Z");

const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };

interface Left {
  sinkRepeatLeft: ModelVisit[];
  settledReportLeft: string[];
}

export class FallbackReplay {
  private firstEndTaken = false;

  private sinkRepeatLeft: ModelVisit[];
  /** The visits a first end posted again gave a report. */
  private readonly endedByRepeat: ModelVisit[] = [];
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly runId: string,
    private readonly replayed: ModelVisit,
    left: Left,
  ) {
    this.sinkRepeatLeft = left.sinkRepeatLeft;
    this.late = new LateReport(left.settledReportLeft);
  }

  static async open(backend: FloorBackend, replayed: ModelVisit, left: Left): Promise<FallbackReplay> {
    const floor = await backend.empty(NOW);

    return new FallbackReplay(floor, await startedRun(floor), replayed, left);
  }

  /** The first run's pod posts its end: the first time, and again as the supervisor's retry. */
  async firstRunEnds(visit: ModelVisit): Promise<void> {
    const repeatedOnOpen = this.firstEndTaken && (await this.isOpen(visit));

    await this.postFirstEnd(visit);
    if (repeatedOnOpen && !(await this.isOpen(visit))) this.endedByRepeat.push(visit);
  }

  private async postFirstEnd(visit: ModelVisit): Promise<void> {
    const again = this.firstEndTaken;
    const taken = (await this.podPosts(visit, FIRST_POD, AGENT_FAILED)) === TAKEN;

    this.firstEndTaken ||= taken;
    if (again && taken) this.sinkRepeatLeft = [];
  }

  private async isOpen(visit: ModelVisit): Promise<boolean> {
    return (await this.visitOf(visit)).report === null;
  }

  /** Both runs fail, and the supervisor's retry of the first end is still to come. */
  async bothRunsFail(): Promise<void> {
    await this.firstRunEnds(this.replayed);
    await this.podPosts(this.replayed, FALLBACK_POD, AGENT_FAILED);
  }

  /** The run of the pod that runs now fails: a phase of the first one, or the agent of the fallback one. */
  async runFails(visit: ModelVisit): Promise<void> {
    const fellBack = await this.hasFallenBack(visit);

    await this.podPosts(visit, fellBack ? FALLBACK_POD : FIRST_POD, fellBack ? AGENT_FAILED : OTHER_PHASE_FAILED);
  }

  /** The open visit succeeds with what its node is to produce; on a cancelled run this is the late report. */
  async succeed(): Promise<void> {
    await this.reportOpen("success", PRODUCED);
  }

  /** The open visit fails; on a cancelled run this is the late report too. */
  async fail(): Promise<void> {
    await this.reportOpen("failed", {});
  }

  private async reportOpen(outcome: string, producedBy: typeof PRODUCED): Promise<void> {
    const [runName] = this.replayed.stationRun;
    const run = (await this.floor.runs.get(this.runId))!;
    const { nodeId, iteration } = (await this.floor.runs.visits(this.runId)).find((each) => each.report === null)!;

    await this.report(nodeId, outcome, producedBy[nodeId]);
    this.late.note(run, { stationRun: [runName, nodeId, iteration] });
  }

  async report(nodeId: string, outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const { runs, loop } = this.floor;
    const visit = (await runs.visits(this.runId)).find((each) => each.nodeId === nodeId && each.report === null)!;

    await postReport(this.floor, { authorization: `Bearer ${SERVICE_TOKEN}` }, visit.id, { outcome, produced });
    await loop.pass();
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
    await this.floor.loop.pass();
  }

  private async hasFallenBack(visit: ModelVisit): Promise<boolean> {
    const { id } = await this.visitOf(visit);

    return Boolean(await this.floor.records.latest(id, "fallback"));
  }

  private async visitOf({ stationRun }: ModelVisit) {
    const [, nodeId, iteration] = stationRun;
    const visits = await this.floor.runs.visits(this.runId);

    return visits.find((each) => each.nodeId === nodeId && each.iteration === iteration)!;
  }

  async read() {
    const [runName] = this.replayed.stationRun;
    const run = (await this.floor.runs.get(this.runId))!;
    const facts = await factsOf(this.floor, this.runId, this.replayed);

    return { ...facts, ...refusedFacts(runName, run), ...stopFacts(runName, run), ...this.late.facts(), sinkRepeatLeft: this.sinkRepeatLeft, endedByRepeat: this.endedByRepeat };
  }

  private async podPosts(visit: ModelVisit, pod: string, event: object): Promise<number> {
    const { loop } = this.floor;
    const found = await this.visitOf(visit);
    const payload = { source: { agent: "drafter", pod }, event };
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${found.id}/sink`, payload });

    await loop.pass();

    return statusCode;
  }
}

async function startedRun({ definitions, runs, loop, events }: ReplayedFloor): Promise<string> {
  await Promise.all([definitions.put("line", "sample", LINE), definitions.put("station", "first", AGENT_STATION), definitions.put("station", "second", SERVICE_STATION), definitions.put("agent_definition", "drafter", AGENT)]);
  const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

  await loop.pass();
  // The agent's pod is up: its cluster claimed the dispatch and acked it.
  const [dispatch] = await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: CLUSTER });

  await events.ack(dispatch!.id, CLUSTER);

  return run.id;
}
