import { useEffect, useState } from "react";
import type { TestStartControls } from "./use-test-start";
import type { WorkerClaims } from "@/socket/studio-connection";

const WORKER_POLL_MS = 2000;

/** The workers that claimed from the floor, asked now and every two seconds, with the moment of the latest ask; a refused ask means none. */
export function useWorkerClaims(controls: Pick<TestStartControls, "workers"> | undefined) {
  const [claims, setClaims] = useState<{ workers: WorkerClaims; now: number }>({ workers: [], now: Date.now() });

  useEffect(() => {
    let ignore = false;
    const ask = () =>
      void controls?.workers().then(
        (workers) => !ignore && setClaims({ workers, now: Date.now() }),
        () => !ignore && setClaims({ workers: [], now: Date.now() }),
      );

    ask();
    const timer = setInterval(ask, WORKER_POLL_MS);

    return () => {
      ignore = true;
      clearInterval(timer);
    };
  }, [controls]);

  return claims;
}
