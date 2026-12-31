// One replay of an abort's claim: who claimed the dispatch holds the abort's first claim, and another cluster offers the same tags.
import type { FloorBackend } from "../blobs/floor.js";
import { AbortWorld, type Visit, type Worker } from "../dispatch/aborts-world.js";

export class AbortClaimsReplay {
  private extraLeft = true;

  private constructor(
    private readonly world: AbortWorld,
    private readonly visit: Visit,
    private readonly holder: Worker,
    private agents: Visit[],
  ) {}

  /** The dispatch of a visit with an Agent was claimed by east, the other one by a worker that names no cluster. */
  static async open(backend: FloorBackend, visit: Visit, agents: Visit[]): Promise<AbortClaimsReplay> {
    const world = await AbortWorld.open(backend);
    const holder: Worker = agents.length > 0 ? "clusterAgent" : "unnamed";

    await world.takeDispatch(holder);
    await world.report();

    return new AbortClaimsReplay(world, visit, holder, agents);
  }

  holderClaims(): Promise<void> {
    return this.claims(this.holder, () => (this.agents = []));
  }

  otherClaims(): Promise<void> {
    return this.claims("otherClusterAgent", () => {});
  }

  async read() {
    const { visit, dispatch, claimed, abort } = await this.world.read();

    return {
      visit: [[this.visit, visit]],
      visitDispatch: [[this.visit, dispatch]],
      routingClaimedOpen: [this.visit].filter(() => claimed),
      visitAbort: [this.visit].filter(() => abort !== undefined),
      routingAbortAcked: [this.visit].filter(() => abort?.ackedAt),
      agentResource: this.agents,
      routingExtraLeft: this.extraLeft ? [true] : [],
    };
  }

  private async claims(worker: Worker, letGo: () => void): Promise<void> {
    const id = await this.world.claimAbort(worker);

    if (!id) return;
    letGo();
    await this.world.ack(worker, id);
    this.extraLeft = false;
  }
}
