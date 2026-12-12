import { useCallback, useEffect, useState } from "react";
import type { CollectionView } from "@protocol";
import type { ExperimentListings, StudioConnection } from "@/socket/studio-connection";

export interface Experiments {
  experiments: ExperimentListings;
  reload: () => void;
}

/** The experiment folders of the open pack, read again whenever the collection changes or `reload` is called. */
export function useExperiments(connection: StudioConnection | undefined, collection: CollectionView | null): Experiments {
  const [listings, setListings] = useState<ExperimentListings>([]);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);

  useEffect(() => {
    let current = true;

    connection?.listExperiments().then((all) => current && setListings(all), () => undefined);

    return () => {
      current = false;
    };
  }, [connection, collection, reloads]);

  return { experiments: listings, reload };
}
