// defineStation: the loop around one function. It claims the station's own dispatches, works each visit, and acks; the floor never calls in.
import { isFloorProblem } from "@re-cinq/floor-client";
import { BriefRefused } from "./brief-refused.js";
import { Floor, type Claimed } from "./floor.js";
import { BatchRenewal } from "./renewal.js";
import type { Handle, RunningStation, StationOptions } from "./types.js";
import { messageOf, workVisit } from "./visit.js";

const DEFAULT_IDLE_MS = 2000;
const DEFAULT_CLAIM_LIMIT = 1;
const BAD_REQUEST = 400;

// eslint-disable-next-line re-lint/max-comment-lines -- TypeDoc publishes this API contract.
/**
 * Claims visits for the named station and posts the report returned by its handler.
 * Set `FLOOR_API_URL` and `FLOOR_SERVICE_TOKEN` before starting the worker.
 * The loop starts immediately unless you pass `start: false` to poll manually.
 */
export function defineStation(name: string, handle: Handle, options: StationOptions = {}): RunningStation {
  const station = new Station(name, handle, options);

  if (options.start !== false) station.start();

  return station;
}

class Station implements RunningStation {
  private readonly floor: Floor;
  private stopped = true;
  private wake: () => void = () => undefined;
  private running: Promise<void> = Promise.resolve();

  constructor(
    private readonly name: string,
    private readonly handle: Handle,
    private readonly options: StationOptions,
  ) {
    this.floor = new Floor({ floorUrl: required(options.floorUrl, "FLOOR_API_URL"), token: required(options.token, "FLOOR_SERVICE_TOKEN") });
  }

  start(): void {
    this.stopped = false;
    this.running = this.untilStopped();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.wake();
    await this.running;
  }

  async once(): Promise<number> {
    const claimed = await this.floor.claim([`station:${this.name}`], this.options.claimLimit ?? DEFAULT_CLAIM_LIMIT);

    const renewal = new BatchRenewal(
      claimed.map((event) => event.id),
      (eventId) => this.floor.renew(eventId),
      (error) => this.survived(error),
    );

    await this.takeAll(claimed, renewal).finally(() => renewal.stop());

    return claimed.length;
  }

  private async takeAll(claimed: Claimed[], renewal: BatchRenewal): Promise<void> {
    for (const [place, event] of claimed.entries()) {
      // An event that waited behind another may have been taken over meanwhile.
      if (place > 0 && !(await renewal.renewNow(event.id))) continue;

      // Renews the whole batch, waiting events too, and again after a visit that ran past its deadline stopped it.
      renewal.start();
      await this.take(event, () => renewal.stop());
      renewal.settle(event.id);
    }
  }

  // Rests only after finding nothing: a queue with more in it should not wait.
  private async untilStopped(): Promise<void> {
    while (!this.stopped) {
      const found = await this.once().catch((error: unknown) => this.survived(error));

      if (found === 0) await this.rest();
    }
  }

  private rest(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, this.options.idleMs ?? DEFAULT_IDLE_MS);

      this.wake = (): void => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  private survived(error: unknown): number {
    this.options.onError?.(error);

    return 0;
  }

  // An abort says the visit is over and asks the worker to let go. A service holds nothing between visits, so there is nothing to do but say it was heard.
  private async take(event: Claimed, onDeadline: () => void): Promise<void> {
    try {
      const work = { floor: this.floor, station: this.name, handle: this.handle, onDeadline };

      if (event.name === "station_run.dispatch") await workVisit(work, event.payload.visitId);
      await this.floor.ack(event.id);
    } catch (error) {
      await this.giveUp(event, error);
    }
  }

  private async giveUp(event: Claimed, error: unknown): Promise<void> {
    this.options.onError?.(error);
    const refusal = refusalDetail(error);

    if (refusal !== null) return this.floor.deadLetter(event.id, refusal);

    await this.floor.fail(event.id, messageOf(error));
  }
}

// A 400 or a refused brief will be refused again on every retry, so only its own reason is worth keeping.
function refusalDetail(error: unknown): string | null {
  if (error instanceof BriefRefused) return error.message;
  if (!isFloorProblem(error) || error.status !== BAD_REQUEST) return null;

  return error.detail ?? error.message;
}

function required(given: string | undefined, variable: string): string {
  const found = given ?? process.env[variable];

  if (!found) throw new Error(`a station needs ${variable}, or the option that replaces it`);

  return found;
}
