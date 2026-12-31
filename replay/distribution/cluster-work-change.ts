// One replay of a changed definition that waits beside the visit's dispatch. The agent's claim offers its cluster's tag too, so it is given the change and, unless paused, the dispatch.
import type { FloorBackend } from "../floor.js";
import { CLUSTER, ClusterAgent, type Claimed, type Credential, type ModelVisit } from "./cluster-work-agent.js";
import { changeFacts, clusterFacts, dispatchFacts } from "./cluster-work-facts.js";

export class ChangeReplay {
  private held: Claimed | undefined;
  private pausesLeft = [CLUSTER];

  private constructor(
    private readonly agent: ClusterAgent,
    private readonly visit: ModelVisit,
  ) {}

  static async open(backend: FloorBackend, credential: Credential, visit: ModelVisit): Promise<ChangeReplay> {
    return new ChangeReplay(await ClusterAgent.open(backend, credential), visit);
  }

  async claim(): Promise<void> {
    const claimed = await this.agent.claim(`cluster:${CLUSTER}`);

    this.held = claimed.find(({ name }) => name === "agent_definition.changed") ?? this.held;
  }

  // The agent settles only a change it holds.
  async apply(): Promise<void> {
    if (!this.held) return;
    await this.agent.reportsLatest();
    await this.agent.settle(this.held.id, "ack");
    this.held = undefined;
  }

  async fail(): Promise<void> {
    if (!this.held) return;
    await this.agent.settle(this.held.id, "fail");
    this.agent.backoffPasses();
    this.held = undefined;
  }

  async pause(): Promise<void> {
    await this.agent.pauses();
    this.pausesLeft = [];
  }

  async read() {
    const { agent, visit } = this;

    return {
      ...(await clusterFacts(agent)),
      ...(await dispatchFacts(agent, visit)),
      ...(await changeFacts(agent)),
      clusterPauseAsked: this.pausesLeft,
    };
  }
}
