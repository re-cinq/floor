// A walk whose visits ask for their brief and then, with the token it carries, for a run of a second line.
import type { VisitBrief } from "@re-cinq/floor-contracts";
import type { LineBody, Run, StationBody, Visit } from "@floor/store";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const REPO = "github.com/re-cinq/floor";
const ANSWERED = 200;
const CREATED = 201;
const UNAUTHORIZED = 401;
const outcomes = ["success", "failed"];
const value = (name: string) => ({ name, kind: "value" as const });

const STATIONS: Record<string, StationBody> = {
  first: { kind: "agent", agentDefinition: "drafter", outcomes, needs: [], produces: [value("draft"), value("notes")] },
  second: { kind: "service", outcomes, needs: [value("draft"), value("notes")], produces: [] },
};

const SAMPLE: LineBody = {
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

const CHILD: LineBody = { entry: "second", exit: "done", args: { draft: { kind: "value" }, notes: { kind: "value" } }, nodes: [{ id: "second", station: "second" }, { id: "done" }], edges: [{ from: "second", to: "done", on: "success" }] };

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };
const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };

const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: ["one", nodeId, iteration] });

export class StartsReplay {
  private runId = "";
  private readonly tokens = new Map<string, string>();
  private readonly askedBy: ModelVisit[] = [];
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    settledReportLeft: string[],
  ) {
    this.late = new LateReport(settledReportLeft);
  }

  static async open(backend: FloorBackend, settledReportLeft: string[]): Promise<StartsReplay> {
    const replay = new StartsReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")), settledReportLeft);

    await replay.begin();

    return replay;
  }

  async askBrief(visit: ModelVisit): Promise<void> {
    const { id } = await this.stored(visit);
    const { statusCode, result } = await call(this.floor, { method: "GET", url: `/station-runs/${id}/brief` });

    if (statusCode === ANSWERED) this.tokens.set(id, (result as VisitBrief).token);
  }

  /** With the token of the visit's brief; a visit that was given none has nothing to ask with. The model walks one start a visit asks for, so no second is asked once one was answered. */
  async startRun(visit: ModelVisit): Promise<void> {
    const token = this.tokens.get((await this.stored(visit)).id);

    if (!token || this.askedBy.length > 0) return;
    const payload = { repo: REPO, startItems: { draft: { kind: "value", ref: "text", by: "asked" }, notes: { kind: "value", ref: "text", by: "asked" } } };
    const { statusCode } = await call(this.floor, { method: "POST", url: "/assembly-lines/child/start", payload }, token);

    if (statusCode === CREATED) this.askedBy.push(visit);
  }

  async report(outcome: "success" | "failed", produced?: Record<string, string>): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    const made = outcome === "success" ? (PRODUCED[visit.nodeId] ?? {}) : {};

    await this.floor.runs.report(visit.id, { outcome, produced: produced ?? made });
    await this.floor.loop.pass();
    this.late.note(run, named(visit));
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async read() {
    const [run, visits, started] = await Promise.all([this.run(), this.visits(), this.floor.runs.list({ lineId: "child" }, { limit: 10 })]);
    const signed = visits.flatMap((visit) => (this.tokens.has(visit.id) ? [visit] : []));

    return {
      run: [["one", "sample", run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      visit: visits.map((visit) => [named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      visitToken: await Promise.all(signed.map(async (visit) => [named(visit), await this.standingOf(visit)])),
      producedItem: producedItems(visits, named),
      startAskedBy: this.askedBy,
      startArrived: started.items.map(() => "one"),
      ...refusedFacts("one", run),
      ...this.late.facts(),
    };
  }

  /** A token is good while a route of its own visit takes it. */
  private async standingOf({ id }: Visit): Promise<string> {
    const { statusCode } = await call(this.floor, { method: "GET", url: `/station-runs/${id}/records?kind=turn` }, this.tokens.get(id));

    return statusCode === UNAUTHORIZED ? "expired" : "good";
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;

    await definitions.put("agent_definition", "drafter", { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } });
    await Promise.all(Object.entries(STATIONS).map(([name, body]) => definitions.put("station", name, body)));
    await Promise.all([definitions.put("line", "sample", SAMPLE), definitions.put("line", "child", CHILD)]);
    const { run } = await runs.start({ lineId: "sample", repo: REPO, startItems: {} });

    this.runId = run.id;
    await loop.pass();
  }

  private async stored({ stationRun: [, nodeId, iteration] }: ModelVisit): Promise<Visit> {
    return (await this.visits()).find((each) => each.nodeId === nodeId && each.iteration === iteration)!;
  }

  private async run(): Promise<Run> {
    return (await this.floor.runs.get(this.runId))!;
  }

  private visits(): Promise<Visit[]> {
    return this.floor.runs.visits(this.runId);
  }
}
