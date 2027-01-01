// A run of the reviewed line whose reviewer sent the first draft back, and what is fresh of its bag, worked out from the stored visits by the rule the open of a visit uses.
import { visitIdsSincePersonActed } from "@re-cinq/floor-assembly-lines";
import type { LineBody, Run, StationBody, Visit } from "@floor/store";
import { buildWalkGraph } from "../../packages/store/src/walk-graph.js";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const NOW = new Date("2026-01-01T00:00:00Z");
const outcomes = ["success", "failed"];

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes, needs: [], produces: [{ name: "draft", kind: "value" }] },
  reviewer: { kind: "human", outcomes, needs: [], produces: [] },
};

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  args: { task: { kind: "value" } },
  nodes: [{ id: "first", station: "first" }, { id: "reviewer", station: "reviewer" }, { id: "marker" }, { id: "done" }],
  edges: [
    { from: "first", to: "reviewer", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 3, unattendedMax: 1 },
    { from: "reviewer", to: "marker", on: "success" },
    { from: "reviewer", to: "first", on: "failed" },
    { from: "marker", to: "done", on: "success" },
  ],
};

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };

// The model's reviewer only reports in this world once its run has settled: no rule here reports for it before.
const reporting = (run: Run, open: Visit[]) => open.find((each) => each.nodeId === "first") ?? (run.outcome ? open[0] : undefined);

const madeBy = ({ nodeId }: Visit, outcome: string): Record<string, string> => (outcome === "success" && nodeId === "first" ? { draft: "text" } : {});

export class FreshReplay {
  private runId = "";
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    settledReportLeft: string[],
  ) {
    this.late = new LateReport(settledReportLeft);
  }

  static async open(backend: FloorBackend, settledReportLeft: string[]): Promise<FreshReplay> {
    const replay = new FreshReplay(await backend.empty(() => NOW), settledReportLeft);

    await replay.begin();
    await replay.report("success");
    await replay.reviewerFails();

    return replay;
  }

  async report(outcome: "success" | "failed", produced?: Record<string, string>): Promise<void> {
    const run = await this.run();
    const visit = reporting(run, await this.openVisits());

    if (visit) await this.send(run, visit, { outcome, produced: produced ?? madeBy(visit, outcome) });
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async read() {
    const [run, visits, bag] = await Promise.all([this.run(), this.visits(), this.floor.runs.bag(this.runId)]);

    return {
      run: [["one", "reviewed", run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      visit: visits.map((visit) => [this.named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      producedItem: producedItems(visits, (visit) => this.named(visit)),
      startItem: "task" in bag ? [["one", "task"]] : [],
      ...(await this.freshness(visits)),
      ...refusedFacts("one", run),
      ...this.late.facts(),
    };
  }

  /** At each report of a person: the visits the rule counts as produced since then, and so what it counts as older. */
  private async freshness(visits: Visit[]) {
    const { definitions } = this.floor;
    const graph = await buildWalkGraph(definitions, "reviewed", LINE);
    const actedAt = visits.filter((visit) => visit.nodeId === "reviewer" && visit.report !== null);
    const since = actedAt.map((acted) => visitIdsSincePersonActed(graph, visits.slice(0, visits.indexOf(acted) + 1))!);
    const older = visits.filter((visit) => since.some((fresh) => !fresh.has(visit.id)) && visits.indexOf(visit) < visits.indexOf(actedAt.at(-1)!));

    return {
      freshFrom: since.map((fresh) => this.named(visits.find((visit) => fresh.has(visit.id))!)),
      staleStartItems: actedAt.length > 0 ? ["one"] : [],
      staleProduce: producedItems(older, (visit) => this.named(visit)),
    };
  }

  private async reviewerFails(): Promise<void> {
    const [run, [visit]] = await Promise.all([this.run(), this.openVisits()]);

    await this.send(run, visit!, { outcome: "failed", produced: {} });
  }

  private async send(run: Run, visit: Visit, report: { outcome: string; produced: Record<string, string> }): Promise<void> {
    await this.floor.runs.report(visit.id, report);
    await this.floor.loop.pass();
    this.late.note(run, this.named(visit));
  }

  private async openVisits(): Promise<Visit[]> {
    return (await this.visits()).filter((each) => each.report === null);
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;

    await definitions.put("agent_definition", "drafter", { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
    await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));
    await definitions.put("line", "reviewed", LINE);
    const { run } = await runs.start({ lineId: "reviewed", repo: "github.com/re-cinq/floor", startItems: { task: { kind: "value", ref: "one", by: "start" } } });

    this.runId = run.id;
    await loop.pass();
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
