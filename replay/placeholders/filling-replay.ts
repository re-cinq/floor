// A walk of a line whose first station runs an agent and lists the earlier failures as a need, so that each of its visits shows what it was given.
import type { Run, Visit } from "@floor/store";
import { LateReport, modelOutcome, producedItems } from "../agent-pods/walk-facts.js";
import { refusedFacts } from "../dispatch/stop-facts.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export type ModelVisit = { stationRun: [string, string, number] };

const STANDINGS: Record<string, string> = { success: "succeeded", failed: "failed" };
const PRODUCED: Record<string, Record<string, string>> = { first: { draft: "text", notes: "text" } };

const named = ({ nodeId, iteration }: Visit): ModelVisit => ({ stationRun: ["one", nodeId, iteration] });

/** The parameters of an agent's prompt are fixed on the visit: its agent settings and the needs of its brief. */
const filled = (visits: Visit[]) =>
  visits.filter(({ agentSettings }) => agentSettings !== null).map((visit) => [named(visit), failuresTold(needsOf(visit).previous_failures)]);

const failuresTold = (needed: string | undefined) => (needed ? needed.split("---").length : 0);

const needsOf = ({ brief }: Visit): Record<string, string | undefined> => brief.needs;

export class FillingReplay {
  private runId = "";
  private readonly late: LateReport<ModelVisit>;

  private constructor(
    private readonly floor: ReplayedFloor,
    settledReportLeft: string[],
  ) {
    this.late = new LateReport(settledReportLeft);
  }

  static async open(backend: FloorBackend, settledReportLeft: string[]): Promise<FillingReplay> {
    const replay = new FillingReplay(await backend.empty(() => new Date("2026-01-01T00:00:00Z")), settledReportLeft);

    await replay.begin();

    return replay;
  }

  async report(outcome: "success" | "failed", produced?: Record<string, string>): Promise<void> {
    const run = await this.run();
    const visit = (await this.visits()).find((each) => each.report === null);

    if (!visit) return;
    const made = outcome === "success" ? (PRODUCED[visit.nodeId] ?? {}) : {};

    await this.floor.runs.report(visit.id, { outcome, produced: produced ?? made, ...(outcome === "failed" && { error: "lint failed" }) });
    await this.floor.loop.pass();
    this.late.note(run, named(visit));
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "a person gave it up" } });
  }

  async read() {
    const [run, visits] = await Promise.all([this.run(), this.visits()]);

    return {
      run: [["one", "sample", run.outcome ? { settled: modelOutcome(run.outcome) } : "open"]],
      visit: visits.map((visit) => [named(visit), visit.report ? STANDINGS[visit.report.outcome]! : "open"]),
      promptFilled: filled(visits),
      producedItem: producedItems(visits, named),
      ...refusedFacts("one", run),
      ...this.late.facts(),
    };
  }

  private async begin(): Promise<void> {
    const { definitions, runs, loop } = this.floor;
    const outcomes = ["success", "failed"];

    await definitions.put("agent_definition", "drafter", { settings: { prompt: "Draft it after {previous_failures}.", image: "img:1", timeoutMinutes: 20 } });
    await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes, needs: [{ name: "previous_failures", kind: "value", optional: true }], produces: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }] });
    await definitions.put("station", "second", { kind: "service", outcomes, needs: [{ name: "draft", kind: "value" }, { name: "notes", kind: "value" }], produces: [] });
    await definitions.put("line", "sample", {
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
    });
    const { run } = await runs.start({ lineId: "sample", repo: "github.com/re-cinq/floor", startItems: {} });

    this.runId = run.id;
    await loop.pass();
  }

  private async run(): Promise<Run> {
    return (await this.floor.runs.get(this.runId))!;
  }

  private visits(): Promise<Visit[]> {
    return this.floor.runs.visits(this.runId);
  }
}
