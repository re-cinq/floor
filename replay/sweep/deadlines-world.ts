// An agent visit whose dispatch a worker holds, on a clock of half hours: the fallback run, the reports and the floor's sweeper.
import type { LineBody } from "@floor/store";
import { Sweeper } from "../../apps/api/src/engine/sweep.js";
import { tickDispatcherUntilIdle } from "../../apps/api/src/test-fixtures.js";
import { postReport } from "../agent-pods/post-report.js";
import { LateReport } from "../agent-pods/walk-facts.js";
import { serviceHeaders } from "../blobs/floor.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export const OPENED_AT = Date.parse("2026-01-01T00:00:00Z");
const MS_PER_MINUTE = 60_000;
const QUEUE_WAIT_MINUTES = 30;
/** Just past the queue wait, which is the agent's timeout too. */
export const STEP_MS = QUEUE_WAIT_MINUTES * MS_PER_MINUTE + 1;
const REPORTED = true;
const HORIZON = 3;
const LINE_ID = "replayed";
const ONE_NODE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };
const AGENT = { settings: { model: "claude-sonnet-5", modelFallback: "gemini-3.1-flash-lite", prompt: "Draft it.", image: "img:1", timeoutMinutes: QUEUE_WAIT_MINUTES } };

export class DeadlinesWorld {
  private step = 0;
  private opened!: { floor: ReplayedFloor; runId: string; visitId: string };
  private lateSweep: string | null = null;
  private lateReports = new LateReport<boolean>([]);

  get floor(): ReplayedFloor {
    return this.opened.floor;
  }

  get runId(): string {
    return this.opened.runId;
  }

  get visitId(): string {
    return this.opened.visitId;
  }

  /** The run that had settled when the sweeper's report reached its visit. */
  get sweptLate(): string | null {
    return this.lateSweep;
  }

  get late(): LateReport<boolean> {
    return this.lateReports;
  }

  get now(): number {
    return this.step;
  }

  private time = () => new Date(OPENED_AT + this.step * STEP_MS);

  static async open(backend: FloorBackend, settledReportLeft: string[]): Promise<DeadlinesWorld> {
    const world = new DeadlinesWorld();

    world.lateReports = new LateReport(settledReportLeft);
    await world.visit(await backend.empty(world.time));

    return world;
  }

  private async visit(floor: ReplayedFloor): Promise<void> {
    const { definitions, runs, events } = floor;

    await definitions.put("agent_definition", "drafter", AGENT);
    await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }] });
    await definitions.put("line", LINE_ID, ONE_NODE);
    const { run } = await runs.start({ lineId: LINE_ID, repo: "r", startItems: {} });

    await floor.loop.pass();
    const [visit] = await runs.visits(run.id);
    const { name, tags } = (await events.listByRun(run.id)).find((event) => event.name === "station_run.dispatch")!;

    await events.claim({ names: [name], tags, limit: 1, claimedBy: "worker" });
    this.opened = { floor, runId: run.id, visitId: visit!.id };
  }

  passTime(): void {
    this.step = Math.min(this.step + 1, HORIZON);
  }

  /** The first run of the agent ends with an exit code a fallback run follows. */
  async firstRunFails(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/station-runs/${this.visitId}/sink`, payload: { kind: "lifecycle", phase: "agent", status: "failed", exitCode: 1 } });
    await this.handleEvents();
  }

  async sweep(): Promise<void> {
    const { runs, events } = this.floor;
    const [run, before] = await Promise.all([runs.get(this.runId), runs.visit(this.visitId)]);

    await new Sweeper({ runs, events, now: this.time }).sweep();
    const after = await runs.visit(this.visitId);

    if (run!.outcome !== null && !before!.report && after!.report) this.lateSweep = run!.outcome;
  }

  async report(outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const [run, visit] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visit(this.visitId)]);

    // A report on a visit that is done changes nothing of it, so it is no late report.
    if (!visit!.report) this.late.note(run!, REPORTED);
    await postReport(this.floor, serviceHeaders(), this.visitId, { outcome, produced });
    await this.handleEvents();
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "by hand" } });
    await this.handleEvents();
  }

  /** The loop's handling of the events alone: a whole pass would sweep too. */
  private async handleEvents(): Promise<void> {
    await tickDispatcherUntilIdle(this.floor);
  }
}
