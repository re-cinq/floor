import { useCallback, useEffect, useState } from "react";
import type { CollectionView } from "@protocol";
import type { ExperimentListings, StudioConnection } from "@/socket/studio-connection";

export interface Experiments {
  experiments: ExperimentListings;
  problem?: string;
  reload: () => void;
}

/** The experiment folders of the open pack, read again whenever the collection changes or `reload` is called. */
export function useExperiments(connection: StudioConnection | undefined, collection: CollectionView | null): Experiments {
  const [listings, setListings] = useState<ExperimentListings>([]);
  const [problem, setProblem] = useState<string>();
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);

  useEffect(() => {
    let current = true;

    connection?.listExperiments().then(
      (all) => {
        if (!current) return;
        setListings(all);
        setProblem(undefined);
      },
      (reason: Error) => current && setProblem(reason.message),
    );

    return () => {
      current = false;
    };
  }, [connection, collection, reloads]);

  return { experiments: listings, problem, reload };
}
