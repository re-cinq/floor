// Keeps the claims on a batch of events until each is settled, so the floor does not hand one to another worker.
import { isFloorProblem } from "@re-cinq/floor-client";

const RENEW_MS = 60_000;
const NOT_FOUND = 404;

/** Renews the claim on each unsettled event once a minute, until the station settles it or another worker is found to hold it. */
export class BatchRenewal {
  // Neither settled by the station nor lost to another worker.
  private readonly unsettled: Set<string>;
  private readonly timers = new Map<string, ReturnType<typeof setInterval>>();

  constructor(
    eventIds: string[],
    private readonly renew: (eventId: string) => Promise<boolean>,
    private readonly onError: (error: unknown) => void,
  ) {
    this.unsettled = new Set(eventIds);
  }

  /** Starts renewing every unsettled event that is not being renewed already. */
  start(): void {
    const idle = [...this.unsettled].filter((eventId) => !this.timers.has(eventId));

    idle.forEach((eventId) => this.timers.set(eventId, setInterval(() => void this.renewNow(eventId), RENEW_MS)));
  }

  stop(): void {
    this.timers.forEach((timer) => clearInterval(timer));
    this.timers.clear();
  }

  settle(eventId: string): void {
    clearInterval(this.timers.get(eventId));
    this.unsettled.delete(eventId);
  }

  /** Renews one claim at once. False when the event is settled or lost; a lost claim is told to onError once. */
  async renewNow(eventId: string): Promise<boolean> {
    if (!this.unsettled.has(eventId)) return false;

    const held = await this.renew(eventId).catch((error: unknown) => {
      // A 404 comes from an API of the previous version, which a later renewal may no longer reach.
      if (!isOlderFloor(error)) this.onError(error);

      return true;
    });

    // A refusal that arrives after the station settled the event is not a lost claim.
    if (held || !this.unsettled.has(eventId)) return held;

    this.settle(eventId);
    this.onError(new Error(`The claim on event ${eventId} was lost, so another worker may be working it.`));

    return false;
  }
}

function isOlderFloor(error: unknown): boolean {
  return isFloorProblem(error) && error.status === NOT_FOUND;
}
