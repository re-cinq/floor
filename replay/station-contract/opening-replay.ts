// The floor of the opening replays: a run of the sample line or of the inspector's, walked by reports, by an agent's result posted to its sink, by new station versions and by the replay's clock.
import type { LineBody, Run, StationBody, Visit } from "@floor/store";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { mintVisitToken } from "../../apps/api/src/visit-token.js";

export type ModelVisit = { stationRun: [string, string, number] };
export type Latest = [string, number][];

export interface Given {
  line: "sample" | "strict";
  stationLatest: Latest;
  settledReportLeft: string[];
}

const BEGAN = Date.parse("2026-01-01T00:00:00Z");
const PAST_MS = 1000;
const TAKEN = 204;
const FAR_EXPIRY = new Date("2100-01-01T00:00:00Z");

const value = (name: string) => ({ name, kind: "value" as const });
const OUTSIDE_ENUM = 'LORE_NODE_RESULT: {"outcome":"success","produced":{"draft":"scribbles","notes":"text"}}';

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ ...value("draft"), enum: ["text"] }, value("notes")] },
  second: { kind: "service", outcomes: ["success", "failed"], needs: [value("draft"), value("notes")], produces: [] },
  inspector: { kind: "service", outcomes: ["success", "cancelled"], needs: [], produces: [] },
};

const LINES: Record<Given["line"], LineBody> = {
  sample: {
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
  },
  strict: {
    entry: "inspector",
    exit: "done",
    fail: "broken",
    args: {},
    nodes: [{ id: "inspector", station: "inspector" }, { id: "done" }, { id: "broken" }],
    edges: [{ from: "inspector", to: "done", on: "success" }, { from: "inspector", to: "broken", on: "always" }],
  },
};

const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };
const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };

export class OpeningReplay {
  private runId = "";
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    private readonly given: Given,
    private readonly clock: { now: number },
  ) {
    this.late = new LateReport(given.settledReportLeft);
  }

  static async open(backend: FloorBackend, given: Given): Promise<OpeningReplay> {
    const clock = { now: BEGAN };
    const replay = new OpeningReplay(await backend.empty(() => new Date(clock.now)), given, clock);

    await replay.begin();

    return replay;
  }

  async report(outcome: "success" | "failed", produced?: Record<string, string>): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    const made = outcome === "success" ? (PRODUCED[visit.nodeId] ?? {}) : {};

    await this.floor.runs.report(visit.id, { outcome, produced: produced ?? made });
    await this.floor.loop.pass();
    this.late.note(run, this.named(visit));
  }

  /** The agent of the visit states a value its enum does not list, and its pod ends. */
  async agentStatesOutsideEnum({ stationRun: [, nodeId, iteration] }: ModelVisit): Promise<void> {
    const visit = (await this.visits()).find((each) => each.nodeId === nodeId && each.iteration === iteration && each.report === null);
    const run = await this.run();

    if (!visit || run.finishedAt) return;
    const { config } = this.floor;
    const token = mintVisitToken(visit.id, FAR_EXPIRY, config.visitTokenSecret);
    const events = [{ type: "result", result: OUTSIDE_ENUM, is_error: false }, { kind: "lifecycle", phase: "agent", status: "succeeded" }];

    for (const event of events) await this.posted(visit.id, token, event);
    await this.floor.loop.pass();
  }

  async publish(station: string): Promise<void> {
    await this.floor.definitions.put("station", station, { ...STATIONS[station]!, mustChange: true });
  }

  async deadlinePasses({ stationRun: [, nodeId, iteration] }: ModelVisit): Promise<void> {
    const visit = (await this.visits()).find((each) => each.nodeId === nodeId && each.iteration === iteration)!;

    this.clock.now = Math.max(this.clock.now, visit.deadline!.getTime() + PAST_MS);
    await this.floor.loop.pass();
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async read() {
    const [run, visits] = await Promise.all([this.run(), this.visits()]);
    const versions = await Promise.all(this.given.stationLatest.map(async ([id]) => ({ id, held: await this.floor.definitions.versions("station", id) })));

    const resolved = async (visit: Visit) => {
      const held = await this.floor.definitions.versions("station", visit.nodeId);

      return [this.named(visit), held.length - held.findIndex((version) => version.hash === visit.stationHash)];
    };

    return {
      run: [["one", this.given.line, run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      visit: visits.map((visit) => [this.named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      visitResolved: await Promise.all(visits.map(resolved)),
      stationLatest: versions.map(({ id, held }) => [id, held.length]),
      producedItem: producedItems(visits, (visit) => this.named(visit)),
      deadlinePassed: visits.filter(({ deadline }) => deadline !== null && deadline.getTime() < this.clock.now).map((visit) => this.named(visit)),
      ...refusedFacts("one", run),
      ...this.late.facts(),
    };
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;
    const agent = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

    await definitions.put("agent_definition", "drafter", agent);
    const pinned = await definitions.put("station", "second", STATIONS.second);

    await Promise.all([definitions.put("station", "first", STATIONS.first), definitions.put("station", "inspector", STATIONS.inspector)]);
    await definitions.put("line", this.given.line, this.pinning(pinned.hash));
    await Promise.all(this.given.stationLatest.filter(([, latest]) => latest > 1).map(([id]) => this.publish(id)));
    const { run } = await runs.start({ lineId: this.given.line, repo: "github.com/re-cinq/floor", startItems: {} });

    this.runId = run.id;
    await loop.pass();
  }

  /** The node of the second station pins its first version. */
  private pinning(hash: string): LineBody {
    const line = LINES[this.given.line];
    const nodes = line.nodes.map((node) => (node.id === "second" ? { ...node, station: `second@${hash}` } : node));

    return { ...line, nodes };
  }

  private async posted(visitId: string, token: string, event: object): Promise<void> {
    const { statusCode } = await call(this.floor, { method: "POST", url: `/station-runs/${visitId}/sink`, payload: { source: { agent: "drafter", pod: "agent-job" }, event } }, token);

    if (statusCode !== TAKEN) throw new Error(`the sink answered ${statusCode}`);
  }

  private async run(): Promise<Run> {
    return (await this.floor.runs.get(this.runId))!;
  }

  private visits(): Promise<Visit[]> {
    return this.floor.runs.visits(this.runId);
  }

  private named({ nodeId, iteration }: Visit): ModelVisit {
    return { stationRun: ["one", nodeId, iteration] };
  }
}
