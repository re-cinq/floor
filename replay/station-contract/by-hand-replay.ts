// A cancelled run of a line with a checker no walk reaches here, which a person starts by hand, as they may the second station.
import { Refusal, type LineBody, type Run, type StationBody, type Visit } from "@floor/store";
import { visitIdsSincePersonActed } from "@re-cinq/floor-assembly-lines";
import { buildWalkGraph } from "../../packages/store/src/walk-graph.js";
import { modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const PERSON = "ana";
const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed", cancelled: "cancelled" };
const value = (name: string) => ({ name, kind: "value" as const });

const STATIONS: Record<string, StationBody> = {
  first: { kind: "service", outcomes: ["success", "failed", "checked"], needs: [], produces: [value("draft")] },
  second: { kind: "service", outcomes: ["success", "failed"], needs: [value("draft")], produces: [] },
  checker: { kind: "service", outcomes: ["success", "failed"], needs: [{ ...value("draft"), fresh: true }], produces: [] },
};

const LINE: LineBody = {
  entry: "first",
  exit: "done",
  fail: "abandoned",
  args: { ticket: { kind: "value", subject: true } },
  nodes: [{ id: "first", station: "first" }, { id: "second", station: "second" }, { id: "checker", station: "checker" }, { id: "done" }, { id: "abandoned" }],
  edges: [
    { from: "first", to: "second", on: "success" },
    { from: "first", to: "first", on: "failed", iterationMax: 1 },
    { from: "first", to: "checker", on: "checked" },
    { from: "second", to: "done", on: "success" },
    { from: "second", to: "abandoned", on: "always" },
    { from: "checker", to: "done", on: "success" },
    { from: "checker", to: "abandoned", on: "always" },
  ],
};

const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: ["one", nodeId, iteration] });

export class ByHandReplay {
  private runId = "";
  private handRefused: string[] = [];

  private constructor(
    private readonly floor: ReplayedFloor,
    private reopenLeft: string[],
  ) {}

  static async open(backend: FloorBackend, reopenLeft: string[]): Promise<ByHandReplay> {
    const replay = new ByHandReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")), reopenLeft);

    await replay.begin();

    return replay;
  }

  /** The model walks one start by hand of this run; a refusal for any other reason than the draft is the replay's fault. */
  async startByHand(nodeId: string): Promise<void> {
    if (this.reopenLeft.length === 0) return;

    try {
      await this.floor.runs.openVisitByHand(this.runId, nodeId, PERSON);
      await this.floor.loop.pass();
    } catch (error) {
      if (!(error instanceof Refusal) || !error.message.includes("draft")) throw error;
      this.handRefused = this.reopenLeft;
    }

    this.reopenLeft = [];
  }

  async report(outcome: "success" | "failed"): Promise<void> {
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit || (await this.run()).finishedAt) return;
    const made: Record<string, string> = visit.nodeId === "first" ? { draft: "text" } : {};

    await this.floor.runs.report(visit.id, { outcome, produced: made });
    await this.floor.loop.pass();
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async read() {
    const [run, visits] = await Promise.all([this.run(), this.visits()]);

    return {
      run: [["one", "sample", run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      runAbout: [["one", "one"]],
      visit: visits.map((visit) => [named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      producedItem: producedItems(visits, named),
      openedByHand: visits.filter(({ requestedBy }) => requestedBy === PERSON).map(named),
      reopenLeft: this.reopenLeft,
      contractHandRefused: this.handRefused,
      ...(await this.freshness(visits)),
      ...refusedFacts("one", run),
    };
  }

  /** Worked out from the stored visits by the rule the open of a visit uses. */
  private async freshness(visits: Visit[]) {
    const graph = await buildWalkGraph(this.floor.definitions, "sample", LINE);
    const since = visitIdsSincePersonActed(graph, visits);
    const older = since ? visits.filter(({ id }) => !since.has(id)) : [];

    return {
      freshFrom: since ? visits.filter(({ id }) => since.has(id)).slice(0, 1).map(named) : [],
      staleStartItems: since ? ["one"] : [],
      staleProduce: producedItems(older, named),
    };
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;

    await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));
    await definitions.put("line", "sample", LINE);
    const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: { ticket: { kind: "value", ref: "one", by: "start" } } });

    this.runId = run.id;
    await loop.pass();
    await this.report("success");
    await this.cancel();
  }

  private async run(): Promise<Run> {
    return (await this.floor.runs.get(this.runId))!;
  }

  private visits(): Promise<Visit[]> {
    return this.floor.runs.visits(this.runId);
  }
}
