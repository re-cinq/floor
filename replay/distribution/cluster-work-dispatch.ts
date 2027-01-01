// One replay of the visit's dispatch and abort. The pod is the agent's own side: the floor holds no provider client.
import type { FloorBackend } from "../floor.js";
import { CLUSTER, ClusterAgent, type Claimed, type Credential, type ModelVisit } from "./cluster-work-agent.js";
import { abortWaits, clusterFacts, dispatchFacts } from "./cluster-work-facts.js";

export class DispatchReplay {
  private held: Claimed | undefined;
  private hasPod = false;
  private pausesLeft = [CLUSTER];
  private resumesLeft: string[] = [];

  private constructor(
    private readonly agent: ClusterAgent,
    private readonly visit: ModelVisit,
  ) {}

  static async open(backend: FloorBackend, credential: Credential, visit: ModelVisit): Promise<DispatchReplay> {
    return new DispatchReplay(await ClusterAgent.open(backend, credential), visit);
  }

  /** A start whose cluster is paused already: a putting back may be asked, a pause not. */
  async startPaused(): Promise<void> {
    await this.agent.pauses();
    [this.pausesLeft, this.resumesLeft] = [[], [CLUSTER]];
  }

  async startCancelled(): Promise<void> {
    await this.claim();
    await this.launch();
    await this.agent.cancelsRun();
  }

  /** The agent's claim by its kind and its cluster, which the rules for the dispatch and for the abort both are. */
  async claim(): Promise<void> {
    const claimed = await this.agent.claim(`cluster:${CLUSTER}`);

    this.held = claimed.find(({ name }) => name === "station_run.dispatch") ?? this.held;
    const abort = claimed.find(({ name }) => name === "station_run.abort");

    if (!abort) return;
    this.hasPod = false;
    await this.agent.settle(abort.id, "ack");
  }

  async launch(): Promise<void> {
    // A service token reads every brief, so on it the agent launches only what it claimed. A cluster token is refused by the floor, so that agent just asks.
    if (!this.agent.onOwnToken && !this.held) return;
    if (!(await this.agent.readsBrief())) return;
    this.hasPod = true;
    if (this.held) await this.agent.settle(this.held.id, "ack");
    this.held = undefined;
  }

  async pause(): Promise<void> {
    await this.agent.pauses();
    this.pausesLeft = [];
  }

  async putBack(): Promise<void> {
    await this.agent.isPutBack();
    this.resumesLeft = [];
  }

  async read() {
    const { agent, visit } = this;

    return {
      ...(await clusterFacts(agent)),
      ...(await dispatchFacts(agent, visit)),
      visitAbort: (await abortWaits(agent)) ? [visit] : [],
      agentResource: this.hasPod ? [visit] : [],
      clusterPauseAsked: this.pausesLeft,
      clusterResumeAsked: this.resumesLeft,
    };
  }
}
