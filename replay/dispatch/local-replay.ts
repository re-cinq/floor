// One replay: an agent visit and its dispatch, the local agents with the real launcher and a fake CLI on the host, and a person who may cancel the run.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isAlive, pause, type LauncherHarness } from "../../packages/agent-runner/src/local-cli-launcher.fixtures.js";
import { LocalCliLauncher } from "../../packages/agent-runner/src/local-cli-launcher.js";
import { CLAIM_STALE_MS } from "../../packages/store/src/events.js";
import type { FloorBackend, ReplayedFloor } from "../blobs/floor.js";
import { LocalAgent } from "./local-agent.js";
import { ATTEMPTS_SPENT, factsOf, type ModelVisit } from "./local-facts.js";

const LINE_ID = "replayed";
const AGENT = { settings: { model: "claude-sonnet-4-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };
/** How long a CLI takes to say that it started, or to die. */
const SETTLE_MS = 400;
const CLI_LIFE_MS = 600_000;
const MINUTE_MS = 60_000;

interface Opened {
  floor: ReplayedFloor;
  runId: string;
  visitId: string;
}

export interface Given {
  visit: ModelVisit;
  standing: string;
  cancelled: boolean;
  /** The floor was lost after a first launch of the visit. */
  failedBack: boolean;
}

export class LocalReplay {
  private clock = new Date();
  private opened!: Opened;
  private agent!: LocalAgent;
  private launcher!: LocalCliLauncher;
  private startsLog = "";
  private stopped = false;
  private launchRefused = false;

  private constructor(private readonly visit: ModelVisit) {}

  static async open(backend: FloorBackend, harness: LauncherHarness, given: Given): Promise<LocalReplay> {
    const replay = new LocalReplay(given.visit);

    const floor = await backend.empty(() => replay.clock, 0);

    replay.opened = await openVisit(floor);
    replay.startsLog = join(harness.tempDir("replay-starts-"), "pids");
    harness.installFakeClaude({ startsLog: replay.startsLog, lingerMs: CLI_LIFE_MS });
    replay.launcher = new LocalCliLauncher({ root: harness.root, permission: "acceptEdits", gitAndGh: false, checkoutOf: () => undefined, picksOfRun: () => replay.picks() });
    const { server } = floor;

    replay.agent = new LocalAgent(server, replay.launcher);
    await replay.spendAttempts();
    await replay.arrive(given);

    return replay;
  }

  /** The dispatch has already failed every attempt but those the model leaves it. */
  private async spendAttempts(): Promise<void> {
    const { events } = this.opened.floor.deps;
    const { id } = await this.dispatch();

    for (let attempt = 0; attempt < ATTEMPTS_SPENT; attempt += 1) {
      await events.claim({ names: ["station_run.dispatch"], tags: ["kind:agent"], limit: 1, claimedBy: "localAgents" });
      await events.fail(id, "the launch failed");
      this.clock = (await this.dispatch()).availableAt;
    }
  }

  /** The loop's tick, which claims the dispatch once its backoff has passed, or the abort. */
  async tick(): Promise<void> {
    const { availableAt } = await this.dispatch();

    if (availableAt > this.clock) this.clock = availableAt;
    await this.agent.tick();
    await this.settleKills();
  }

  /** The entry ends its loop before it stops the launcher, so a visit still open is not launched afterwards. */
  async answer(): Promise<void> {
    if (this.stopped && (await this.isOpen())) return;
    if (!(await this.agent.answer())) return;
    await pause(SETTLE_MS);
  }

  /** The launcher rejects the launch of the held tick, and the claim loop fails the dispatch back. */
  async failLaunch(): Promise<void> {
    this.launchRefused = true;
    await this.agent.answer();
    this.launchRefused = false;
  }

  /** Longer than a claim stays fresh, which the local agents never renew. */
  claimAges(): void {
    this.clock = new Date(this.clock.getTime() + CLAIM_STALE_MS + MINUTE_MS);
  }

  private picks(): undefined {
    if (this.launchRefused) throw new Error("the launch failed");

    return undefined;
  }

  /** The floor is lost between the two asks of one launch, so only a visit the floor still briefs, with no command yet, has that step. */
  async loseFloor(): Promise<void> {
    if (this.stopped || this.alive().length > 0 || !(await this.isOpen())) return;
    if (!(await this.agent.answer({ losingFloor: true }))) return;
    await pause(SETTLE_MS);
  }

  async cancel(): Promise<void> {
    await this.opened.floor.deps.runs.cancel(this.opened.runId, "by hand");
  }

  /** What the start says of the dispatch and the run, reached the way the floor and the local agents reach it. */
  private async arrive({ standing, cancelled, failedBack }: Given): Promise<void> {
    if (failedBack) await this.loseFloorAfterClaim();
    if (standing === "claimed" || standing === "acked") await this.tick();
    if (standing === "acked") await this.answer();
    if (cancelled) await this.cancel();
  }

  private async loseFloorAfterClaim(): Promise<void> {
    await this.tick();
    await this.loseFloor();
  }

  async stop(): Promise<void> {
    await this.launcher.stop();
    this.stopped = true;
  }

  async close(): Promise<void> {
    this.alive().forEach((pid) => process.kill(pid, "SIGKILL"));
    await this.launcher.stop();
  }

  async read() {
    const { floor, runId, visitId } = this.opened;
    const { runs, events } = floor.deps;
    const [run, visit, posted] = await Promise.all([runs.get(runId), runs.visit(visitId), events.listByRun(runId)]);

    return factsOf(this.visit, { run: run!, visit: visit!, events: posted, commands: this.alive().length, stopped: this.stopped, now: this.clock });
  }

  private async isOpen(): Promise<boolean> {
    const run = await this.opened.floor.deps.runs.get(this.opened.runId);

    return run!.outcome === null;
  }

  private alive(): number[] {
    const started = existsSync(this.startsLog) ? readFileSync(this.startsLog, "utf8").trim().split("\n").map(Number) : [];

    return started.filter(isAlive);
  }

  private async settleKills(): Promise<void> {
    if (this.alive().length === 0) return;
    await pause(SETTLE_MS);
  }

  private async dispatch() {
    const posted = await this.opened.floor.deps.events.listByRun(this.opened.runId);

    return posted.find((event) => event.name === "station_run.dispatch")!;
  }
}

async function openVisit(floor: ReplayedFloor): Promise<Opened> {
  const { definitions, runs } = floor.deps;

  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "replayed", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [], produces: [] });
  await definitions.put("line", LINE_ID, { entry: "replayed", exit: "done", args: {}, nodes: [{ id: "replayed", station: "replayed" }, { id: "done" }], edges: [{ from: "replayed", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: LINE_ID, repo: "r", startItems: {} });
  const { visit } = await runs.openVisit(run.id, "replayed", 1);

  return { floor, runId: run.id, visitId: visit.id };
}
