// Keeps the claims on a batch of events until each is settled, so the floor does not hand one to another worker.
import { isFloorProblem } from "@re-cinq/floor-client";

const RENEW_MS = 60_000;
const NOT_FOUND = 404;

/** Renews the claim on each unsettled event once a minute, until it is settled, lost, or the floor has no route to renew it. */
export class BatchRenewal {
  private readonly unsettled: Set<string>;
  private readonly stops = new Map<string, () => void>();

  constructor(
    eventIds: string[],
    private readonly renew: (eventId: string) => Promise<boolean>,
    private readonly onError: (error: unknown) => void,
  ) {
    this.unsettled = new Set(eventIds);
  }

  /** Starts renewing every unsettled event that is not being renewed already. */
  start(): void {
    const idle = [...this.unsettled].filter((eventId) => !this.stops.has(eventId));

    idle.forEach((eventId) => this.stops.set(eventId, keepRenewing(() => this.renew(eventId), this.onError)));
  }

  stop(): void {
    this.stops.forEach((stop) => stop());
    this.stops.clear();
  }

  settle(eventId: string): void {
    this.stops.get(eventId)?.();
    this.unsettled.delete(eventId);
  }

  /** Renews one claim at once. False only when the floor answers that another worker holds it. */
  async renewNow(eventId: string): Promise<boolean> {
    return this.renew(eventId).catch((error: unknown) => {
      if (!isOlderFloor(error)) this.onError(error);

      return true;
    });
  }
}

function keepRenewing(renew: () => Promise<boolean>, onError: (error: unknown) => void): () => void {
  const stop = (): void => clearInterval(timer);

  const renewOnce = async (): Promise<void> => {
    if (!(await renew())) stop();
  };

  const stopIfNoRoute = (error: unknown): void => (isOlderFloor(error) ? stop() : onError(error));
  const timer = setInterval(() => void renewOnce().catch(stopIfNoRoute), RENEW_MS);

  return stop;
}

function isOlderFloor(error: unknown): boolean {
  return isFloorProblem(error) && error.status === NOT_FOUND;
}
