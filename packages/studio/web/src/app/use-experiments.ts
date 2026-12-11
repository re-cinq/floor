import { useEffect, useState } from "react";
import type { CollectionView } from "@protocol";
import type { ExperimentListings, StudioConnection } from "@/socket/studio-connection";

/** The experiment folders of the open pack, read again whenever the collection changes. */
export function useExperiments(connection: StudioConnection, collection: CollectionView | null): ExperimentListings {
  const [listings, setListings] = useState<ExperimentListings>([]);

  useEffect(() => {
    let current = true;

    connection.listExperiments().then((all) => current && setListings(all), () => undefined);

    return () => {
      current = false;
    };
  }, [connection, collection]);

  return listings;
}
