import { useMemo } from "react";
import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import FloorServerButton from "./FloorServerButton";
import { serviceStationsOf } from "./service-stations-of";
import { useFloorConnection } from "./use-floor-connection";
import { useWorkerClaims } from "./use-worker-claims";

interface Props {
  studio: StudioConnection | undefined;
  collection: CollectionView;
}

/** The floor server button of the sidebar: the studio's floor, its workers and the service stations of every line. */
export default function FloorServer({ studio, collection }: Props) {
  const controls = useMemo(() => studio && { floorConnection: () => studio.floorConnection(), workers: () => studio.floorWorkers(), reopened: (listener: () => void) => studio.onOpened(listener) }, [studio]);
  const floorConnection = useFloorConnection(controls);
  const { workers, now } = useWorkerClaims(controls);
  const stations = [...new Set(collection.lines.flatMap(serviceStationsOf))];

  return <FloorServerButton {...{ floorConnection, workers, now, stations }} />;
}
