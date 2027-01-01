// One replay of a local visit: an agent visit that needs a checkout, and runLocalAgents with its own claim loop and launcher, ticked one turn at a time.
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, vi } from "vitest";
import { createFloorClient, serviceToken } from "@re-cinq/floor-client";
import { runLocalAgents } from "../../packages/agent-runner/src/local-agents.js";
import { SERVICE_TOKEN, type FloorBackend, type ReplayedFloor } from "../floor.js";
import { FakeClaude } from "./fake-claude.js";
import { GatedNetwork } from "./gated-network.js";

const FLOOR_URL = "http://floor.test";
const REPO = "github.com/re-cinq/floor";
const AGENT = { settings: { model: "claude-sonnet-5-6", prompt: "Draft it.", image: "img:1", timeoutMinutes: 20 } };
const LOST_SETTLE_MS = 50;
const NEVER_ARRIVED = "its report never arrived";
const NOW = () => new Date("2026-01-01T00:00:00Z");
const WAIT = { timeout: 5_000, interval: 10 };

const isBrief = (path: string) => path.endsWith("/brief");

export class AgentsReplay {
  private readonly claude = new FakeClaude();
  private readonly checkout = join(this.claude.folder, "checkout");
  private network!: GatedNetwork;
  private visitId = "";
  private running = true;
  private wake: (() => void) | null = null;
  private loop: Promise<void> = Promise.resolve();
  private endLost = false;
  private briefsAsked = 0;
  private endsPosted = 0;

  private constructor(private readonly floor: ReplayedFloor) {}

  /** The floor enqueues the dispatch, the loop claims it and waits at its brief. */
  static async open(backend: FloorBackend): Promise<AgentsReplay> {
    const replay = new AgentsReplay(await backend.empty(NOW));

    await replay.begin();

    return replay;
  }

  private async begin(): Promise<void> {
    mkdirSync(this.checkout);
    this.network = new GatedNetwork(this.floor, (path, body) => this.holds(path, body));
    vi.stubGlobal("fetch", this.network.fetch);
    vi.stubEnv("PATH", `${this.claude.folder}:${process.env.PATH}`);
    this.visitId = await openVisit(this.floor);
    this.loop = this.runLoop();
    await vi.waitFor(() => this.expectHeld(), WAIT);
  }

  /** Held: the first brief of the dispatch, and the first post of an end, which is the tool's; the check of ended agents posts its own end after it. */
  private holds(path: string, { kind, phase }: { kind?: string; phase?: string }): boolean {
    if (isBrief(path)) return this.briefsAsked++ === 0;

    return kind === "lifecycle" && phase === "agent" && this.endsPosted++ === 0;
  }

  private runLoop(): Promise<void> {
    const floor = createFloorClient({ url: FLOOR_URL, token: serviceToken(SERVICE_TOKEN), fetchFn: this.network.fetch });
    const settings = { floorUrl: FLOOR_URL, token: SERVICE_TOKEN, clusterId: "local", root: join(this.claude.folder, "visits"), permission: "acceptEdits" as const, gitAndGh: false, checkouts: { [`https://${REPO}`]: this.checkout, [REPO]: this.checkout } };

    return runLocalAgents({
      floor,
      settings,
      timings: { endedGraceMs: 0, endedCheckMs: 0 },
      running: () => this.running,
      sleep: () => this.sleep(),
      onError: (error) => {
        if (this.running) throw error;
      },
    });
  }

  /** The loop rests until a step wakes it; a replay that closes lets it run out. */
  private sleep(): Promise<void> {
    return this.running ? new Promise((resolve) => (this.wake = resolve)) : Promise.resolve();
  }

  async failInit(): Promise<void> {
    if (!this.holdsBrief()) return;
    rmSync(this.checkout, { recursive: true });
    this.network.held!.deliver();
    await vi.waitFor(async () => expect(await this.report()).toBeTruthy(), WAIT);
    await this.sleeping();
  }

  async startTool(): Promise<void> {
    if (!this.holdsBrief()) return;
    this.network.held!.deliver();
    await vi.waitFor(() => expect(this.claude.started()).toHaveLength(1), WAIT);
    await this.sleeping();
  }

  async exitTool(code: number): Promise<void> {
    if (this.claude.started().length === 0 || this.endPost()) return;
    this.claude.exit(code);
    await vi.waitFor(() => this.expectHeld(), WAIT);
  }

  async postEnd(): Promise<void> {
    if (!this.holdsEnd()) return;
    this.network.held!.deliver();
    await vi.waitFor(async () => expect(await this.report()).toBeTruthy(), WAIT);
  }

  async loseEnd(): Promise<void> {
    if (!this.holdsEnd()) return;
    this.endLost = true;
    this.network.held!.lose();
    await new Promise((resolve) => setTimeout(resolve, LOST_SETTLE_MS));
  }

  /** One turn of the claim loop, which reads the ended agents after its claim. */
  async checkEnded(): Promise<void> {
    if (!this.wake) return;
    const { wake } = this;

    this.wake = null;
    wake();
    await this.sleeping();
  }

  async close(): Promise<void> {
    this.running = false;
    this.network.held?.lose();
    this.claude.exit(1);
    this.wake?.();
    await this.loop;
    this.claude.close();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }

  async read() {
    const dispatched = this.claude.started().length > 0;
    const report = await this.report();

    return {
      localVisit: [this.phase()],
      localTold: report ? [await this.told(report)] : [],
      localEndLost: this.endLost ? [true] : [],
      localToolStarted: dispatched ? [true] : [],
    };
  }

  /** Read off what the launcher posted and whether its CLI started. */
  private phase(): string {
    const end = this.endPost();

    if (end) return end.exitCode === 0 ? "endedWell" : "endedBadly";
    if (this.network.sinkPosts.some((post) => post.phase === "init")) return "initFailed";

    return this.claude.started().length > 0 ? "running" : "claimed";
  }

  private async told({ outcome, error }: { outcome: string; error?: string }): Promise<string> {
    if (error?.includes(NEVER_ARRIVED)) return "neverArrived";
    if (outcome === "success") return "succeeded";

    return (await this.loggedPhase()) === "init" ? "initFailed" : "failed";
  }

  private async loggedPhase(): Promise<string | undefined> {
    const logged = await this.floor.records.latest(this.visitId, "log");

    return (logged?.body as { phase?: string } | undefined)?.phase;
  }

  private endPost() {
    return this.network.sinkPosts.find((post) => post.kind === "lifecycle" && post.phase === "agent");
  }

  private async report() {
    return (await this.floor.runs.visit(this.visitId))!.report;
  }

  private holdsBrief(): boolean {
    return this.network.held !== null && this.network.held.body.kind === undefined;
  }

  private holdsEnd(): boolean {
    return this.network.held !== null && this.network.held.body.phase === "agent";
  }

  private expectHeld(): void {
    expect(this.network.held).not.toBeNull();
  }

  private async sleeping(): Promise<void> {
    await vi.waitFor(() => expect(this.wake).not.toBeNull(), WAIT);
  }
}

async function openVisit({ definitions, runs }: ReplayedFloor): Promise<string> {
  await definitions.put("agent_definition", "drafter", AGENT);
  await definitions.put("station", "drafting", { kind: "agent", agentDefinition: "drafter", outcomes: ["success", "failed"], needs: [{ name: "repo", kind: "git", access: "read" }], produces: [] });
  await definitions.put("line", "replayed", { entry: "work", exit: "done", args: { repo: { kind: "git" } }, nodes: [{ id: "work", station: "drafting" }, { id: "done" }], edges: [{ from: "work", to: "done", on: "success" }] });
  const { run } = await runs.start({ lineId: "replayed", repo: REPO, startItems: { repo: { kind: "git", ref: `${REPO}@main`, by: "start", sha: "9e1f" } } });
  const { visit } = await runs.openVisit(run.id, "work", 1);

  return visit.id;
}
