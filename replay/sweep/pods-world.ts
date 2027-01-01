// An agent visit a cluster agent holds, on a clock of twelve hours to a step: the real cluster agent, the pod that ends and what the sink answers.
import type { LineBody } from "@floor/store";
import { ClusterAgentProcess } from "../cluster-agent/cluster-agent.js";
import { claimingNothing, chained, type Intercept } from "../cluster-agent/floor-http.js";
import { MemoryKube } from "../cluster-agent/memory-kube.js";
import { LateReport } from "../agent-pods/walk-facts.js";
import { postReport } from "../agent-pods/post-report.js";
import { serviceHeaders } from "../blobs/floor.js";
import { call, type FloorBackend, type ReplayedFloor } from "../floor.js";

export const OPENED_AT = Date.parse("2026-01-01T00:00:00Z");
const HALF_DAY_MS = 43_200_000;
const PAST_HALF_A_DAY_MS = 500;
const REPORTED = true;
const FIRST_REDIRECT = 300;
const CONFLICT = 409;
/** A little over half a day, so that two steps put an Agent made at the first one past a day old. */
export const STEP_MS = HALF_DAY_MS + PAST_HALF_A_DAY_MS;
const HORIZON = 2;
const CLUSTER = "internal";
const LINE_ID = "replayed";
const PAST_A_CHECK_MS = 61_000;
const DEADLINE_STEPS = 6;
const MS_PER_MINUTE = 60_000;
const QUEUE_WAIT_MINUTES = 30;
const ONE_NODE: LineBody = { entry: "first", exit: "done", args: {}, nodes: [{ id: "first", station: "first" }, { id: "done" }], edges: [{ from: "first", to: "done", on: "success" }] };
const AGENT = { settings: { prompt: "Draft it.", image: "img:1", timeoutMinutes: (DEADLINE_STEPS * HALF_DAY_MS) / MS_PER_MINUTE - QUEUE_WAIT_MINUTES } };

/** The claim is handed to the floor and its ack is not: the dispatch stays held, as the model has it. */
const holdingTheDispatch: Intercept = async (request, send) => (request.path.endsWith("/ack") ? new Response(null, { status: 204 }) : send(request));

export class PodsWorld {
  private step = 0;
  private ticks = 0;
  private opened!: { floor: ReplayedFloor; runId: string; visitId: string };
  private cluster!: { kube: MemoryKube; agentName: string };
  private endedAtStep: number | null = null;
  private endPosted = false;
  private postsRefused = 0;
  private lateOutcome: string | null = null;
  private late = new LateReport<boolean>([]);
  private restartLeft = false;
  private agent!: ClusterAgentProcess;

  get now(): number {
    return this.step;
  }

  get floor(): ReplayedFloor {
    return this.opened.floor;
  }

  get kube(): MemoryKube {
    return this.cluster.kube;
  }

  get runId(): string {
    return this.opened.runId;
  }

  get agentName(): string {
    return this.cluster.agentName;
  }

  /** What was seen to happen, which neither the floor nor the cluster holds. */
  seen() {
    const { endedAtStep, endPosted, postsRefused, lateOutcome, restartLeft } = this;

    return { endedAtStep, endPosted, postsRefused, lateOutcome, restartLeft, ...this.late.facts() };
  }

  private floorTime = () => OPENED_AT + this.step * STEP_MS;

  /** The cluster agent's clock runs on a little with every tick, so that each one reads the ended Agents. */
  private agentTime = () => this.floorTime() + this.ticks * PAST_A_CHECK_MS;

  static async open(backend: FloorBackend, { restartLeft, settledReportLeft }: { restartLeft: boolean; settledReportLeft: string[] }): Promise<PodsWorld> {
    const world = new PodsWorld();

    world.restartLeft = restartLeft;
    world.late = new LateReport(settledReportLeft);

    await world.visit(await backend.empty(() => new Date(world.floorTime())));
    await world.dispatch();

    return world;
  }

  private async visit(floor: ReplayedFloor): Promise<void> {
    const { definitions, runs } = floor;

    await definitions.put("agent_definition", "drafter", AGENT);
    await definitions.put("station", "first", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [{ name: "draft", kind: "value" }] });
    await definitions.put("line", LINE_ID, ONE_NODE);
    const { run } = await runs.start({ lineId: LINE_ID, repo: "r", startItems: {} });

    await floor.loop.pass();
    const [visit] = await runs.visits(run.id);

    this.opened = { floor, runId: run.id, visitId: visit!.id };
  }

  private async dispatch(): Promise<void> {
    const kube = new MemoryKube(this.agentTime);
    kube.putSecret("agent-secrets", { ANTHROPIC_API_KEY: "model-key" });
    const { result } = await call(this.floor, { method: "POST", url: "/clusters", payload: { id: CLUSTER, tags: ["kind:agent"] } });
    const { token } = result as { token: string };

    this.agent = new ClusterAgentProcess({ server: this.floor.server, kube, clusterId: CLUSTER, token, now: this.agentTime, holdsRecipes: false });
    await this.agent.tick(holdingTheDispatch);
    const [launched] = kube.all("agents");

    this.cluster = { kube, agentName: launched!.metadata.name };
  }

  passTime(): void {
    this.step = Math.min(this.step + 1, HORIZON);
  }

  endPod(): void {
    this.endedAtStep = this.step;
    this.kube.setStatus("agents", this.agentName, { phase: "Failed", completedAt: new Date(this.agentTime()).toISOString() });
  }

  /** One turn of the claim loop, which posts for the ended Agents that are due, and the floor takes what it was posted. */
  async checkEnded(): Promise<void> {
    this.ticks += 1;
    const run = await this.floor.runs.get(this.runId);

    await this.agent.tick(chained(claimingNothing, this.watchingTheSink(run!.outcome)));
    await this.floor.loop.pass();
  }

  private watchingTheSink(outcome: string | null): Intercept {
    return async (request, send) => {
      const response = await send(request);

      if (request.path.endsWith("/sink")) this.noteAnswer(response.status, outcome);

      return response;
    };
  }

  private noteAnswer(status: number, outcome: string | null): void {
    if (status === CONFLICT) this.postsRefused += 1;
    if (status >= FIRST_REDIRECT) return;
    this.endPosted = true;
    this.lateOutcome = outcome;
  }

  /** The removal of abandoned Agents alone, which the loop runs in the same turn as the check. */
  async removeAbandoned(): Promise<void> {
    await this.agent.recipes.sweep(new Date(this.agentTime()));
  }

  async restart(): Promise<void> {
    if (!this.restartLeft) return;
    await this.agent.restart();
    this.restartLeft = false;
  }

  async report(outcome: string, produced: Record<string, string> = {}): Promise<void> {
    const [run, visit] = await Promise.all([this.floor.runs.get(this.runId), this.floor.runs.visit(this.opened.visitId)]);

    // A report on a visit that is done changes nothing of it, so it is no late report.
    if (!visit!.report) this.late.note(run!, REPORTED);
    await postReport(this.floor, serviceHeaders(), this.opened.visitId, { outcome, produced });
    await this.floor.loop.pass();
  }

  async cancel(): Promise<void> {
    await call(this.floor, { method: "POST", url: `/assembly-runs/${this.runId}/cancel`, payload: { reason: "by hand" } });
    await this.floor.loop.pass();
  }

  readonly stop = () => this.agent.stop();
}
