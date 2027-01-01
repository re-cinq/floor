// One replay of a model with no local command: an agent visit of an opencode model, the local agents with the real launcher, and a claude on PATH that would note its start.
import { vi } from "vitest";
import { runnableVendors } from "../../packages/agent-runner/src/agent-command.js";
import { LocalCliLauncher } from "../../packages/agent-runner/src/local-cli-launcher.js";
import { vendorOf } from "../../packages/agent-runner/src/vendor.js";
import type { FloorEvent } from "../../packages/store/src/events.js";
import type { FloorBackend, ReplayedFloor } from "../blobs/floor.js";
import { FakeClaude } from "../local-floor/fake-claude.js";
import { ATTEMPTS_SPENT } from "./late-calls-facts.js";
import { LocalAgent } from "./local-agent.js";
import { runEventsOf } from "./run-events.js";
import { stopFacts } from "./stop-facts.js";

const AGENT = { settings: { model: "opencode/qwen3", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };

export type Visit = { stationRun: ["one", "replayed", number] };

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
}

export class LocalVendorReplay {
  private clock = new Date();
  private opened!: Opened;
  private agent!: LocalAgent;
  private readonly claude = new FakeClaude();
  private readonly launcher = new LocalCliLauncher({ root: this.claude.folder, permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined });

  private constructor(private readonly visit: Visit) {}

  static async open(backend: FloorBackend, visit: Visit): Promise<LocalVendorReplay> {
    const replay = new LocalVendorReplay(visit);
    const floor = await backend.empty(() => replay.clock, 0);

    vi.stubEnv("PATH", `${replay.claude.folder}:${process.env.PATH}`);
    replay.opened = await openVisit(floor);
    replay.agent = new LocalAgent(floor.server, replay.launcher);
    await replay.spendAttempts();

    return replay;
  }

  private async spendAttempts(): Promise<void> {
    const { events } = this.opened.floor.deps;
    const { id } = await this.dispatch();

    for (let attempt = 0; attempt < ATTEMPTS_SPENT; attempt += 1) {
      await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "localAgents" });
      await events.fail(id, "the launch failed");
      this.clock = (await this.dispatch()).availableAt;
    }
  }

  async tick(): Promise<void> {
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    await this.agent.tick();
  }

  async answer(): Promise<void> {
    await this.agent.answer();
  }

  async close(): Promise<void> {
    await this.launcher.stop();
    this.claude.close();
    vi.unstubAllEnvs();
  }

  private async dispatch(): Promise<FloorEvent> {
    const posted = await this.opened.floor.deps.events.listByRun(this.opened.runId);

    return posted.find((event) => event.name === "station_run.dispatch")!;
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const { runs, events, definitions } = floor.deps;
    const [run, visit, posted, definition] = await Promise.all([runs.get(runId), runs.visit(visitId), events.listByRun(runId), definitions.latest<typeof AGENT>("agent_definition", "drafter")]);
    const dispatch = posted.find((event) => event.name === "station_run.dispatch")!;
    const { settings } = definition!.body;
    const commands = this.claude.started().length;

    return {
      run: [["one", run!.lineId, run!.outcome === null ? "open" : { settled: run!.outcome }]],
      runEvent: runEventsOf(posted),
      ...stopFacts("one", run!),
      visit: [[this.visit, visit!.report?.outcome ?? "open"]],
      visitAbort: posted.filter((event) => event.name === "station_run.abort").map(() => this.visit),
      abortAcked: posted.filter((event) => event.name === "station_run.abort" && event.ackedAt !== null).map(() => this.visit),
      ...dispatchFacts(this.visit, dispatch),
      localCommand: commands > 0 ? [[this.visit, commands]] : [],
      vendorNotLocal: runnableVendors.includes(vendorOf(settings.model)) ? [] : ["replayed"],
    };
  }
}

function dispatchFacts(visit: Visit, dispatch: FloorEvent) {
  const standing = standingOf(dispatch);
  const failed = dispatch.attempts - ATTEMPTS_SPENT;

  return {
    visitDispatch: [[visit, standing]],
    routingClaimedOpen: [visit].filter(() => dispatch.claimedBy !== null),
    dispatchClaim: standing === "claimed" ? [[visit, "localAgents"]] : [],
    failedLaunches: failed > 0 ? [[visit, failed]] : [],
  };
}

function standingOf({ deadAt, ackedAt, claimedAt, attempts }: FloorEvent): string | { queuedAfter: number } {
  if (deadAt !== null) return "dead";
  if (ackedAt !== null) return "acked";
  if (claimedAt !== null) return "claimed";

  return attempts === ATTEMPTS_SPENT ? "queued" : { queuedAfter: attempts - ATTEMPTS_SPENT };
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs } = floor.deps;

  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "replayed", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] });
  await definitions.put("line", "replayed", { entry: "replayed", exit: "done", args: {}, nodes: [{ id: "replayed", station: "replayed" }, { id: "done" }], edges: [{ from: "replayed", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: "replayed", repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "replayed", 1);

  return { floor, runId: run.id, visitId: visit.id };
}
