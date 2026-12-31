// One replay of an abort: the visit's Agent or command as the workers' own machines hold them, and what the floor holds of the dispatch and the abort.
import type { FloorBackend } from "../blobs/floor.js";
import { AbortWorld, type Visit, type Worker } from "./aborts-world.js";

export interface Given {
  visit: Visit;
  maker: Worker | undefined;
  command: boolean;
  cancelled: boolean;
}

/** The workers every start holds: two clusters that offer the same tags, and the local agents. */
const WORKERS: Worker[] = ["clusterAgent", "otherClusterAgent", "localAgents"];

export class AbortsReplay {
  private maker: Worker | undefined;
  private command: boolean;
  private failedBackOnce = false;

  private constructor(
    private readonly world: AbortWorld,
    private readonly given: Given,
  ) {
    this.maker = given.maker;
    this.command = given.command;
  }

  static async open(backend: FloorBackend, given: Given): Promise<AbortsReplay> {
    const world = await AbortWorld.open(backend);

    await world.takeDispatch(given.maker ?? "localAgents");
    await (given.cancelled ? world.cancel() : world.report());

    return new AbortsReplay(world, given);
  }

  /** A worker that is given the abort lets go of what its own machine holds of the visit, and acks. */
  async letGo(worker: Worker): Promise<void> {
    const id = await this.world.claimAbort(worker);

    if (!id) return;
    if (this.maker === worker) this.maker = undefined;
    await this.world.ack(worker, id);
  }

  async endCommand(): Promise<void> {
    const id = await this.world.claimAbort("localAgents");

    if (!id) return;
    this.command = false;
    await this.world.ack("localAgents", id);
  }

  async failBack(worker: Worker): Promise<void> {
    const id = await this.world.claimAbort(worker);

    if (!id) return;
    await this.world.failBack(worker, id);
    this.failedBackOnce = true;
  }

  async read() {
    const { visit, dispatch, claimed, abort } = await this.world.read();
    const call = this.given.visit;

    return {
      visit: [[call, visit]],
      visitDispatch: [[call, dispatch]],
      routingClaimedOpen: [call].filter(() => claimed),
      visitAbort: [call].filter(() => abort !== undefined),
      abortAcked: [call].filter(() => abort?.ackedAt),
      abortFailedBack: [call].filter(() => this.failedBackOnce && abort!.attempts > 0),
      agentResource: [call].filter(() => this.maker),
      agentMadeBy: this.maker ? [[call, this.maker]] : [],
      localCommand: this.command ? [[call, 1]] : [],
      dispatchWorker: WORKERS,
      ...(this.given.cancelled ? { run: [["one", "sample", { settled: await this.world.runOutcome() }]] } : {}),
    };
  }
}
