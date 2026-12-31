// Keeps the claim on an event until it is settled, so the floor does not hand it to another worker.
import { isFloorProblem } from "@re-cinq/floor-client";

const RENEW_MS = 60_000;
const NOT_FOUND = 404;

/** Renews each minute until the returned function is called, the claim is lost, or the floor has no route to renew it. */
export function keepRenewing(renew: () => Promise<boolean>, onError: (error: unknown) => void): () => void {
  const stop = (): void => clearInterval(timer);

  const renewOnce = async (): Promise<void> => {
    if (!(await renew())) stop();
  };

  const stopIfNoRoute = (error: unknown): void => (isFloorProblem(error) && error.status === NOT_FOUND ? stop() : onError(error));
  const timer = setInterval(() => void renewOnce().catch(stopIfNoRoute), RENEW_MS);

  return stop;
}
