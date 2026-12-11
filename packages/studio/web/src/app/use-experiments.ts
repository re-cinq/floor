import { useCallback, useEffect, useState } from "react";
import type { CollectionView } from "@protocol";
import type { ExperimentListings, StudioConnection } from "@/socket/studio-connection";

/** The experiment folders of the open pack, read again whenever the collection changes or `reload` is called. */
export function useExperiments(connection: StudioConnection, collection: CollectionView | null): { experiments: ExperimentListings; reload: () => void } {
  const [listings, setListings] = useState<ExperimentListings>([]);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((count) => count + 1), []);

  useEffect(() => {
    let current = true;

    connection.listExperiments().then((all) => current && setListings(all), () => undefined);

    return () => {
      current = false;
    };
  }, [connection, collection, reloads]);

  return { experiments: listings, reload };
}
