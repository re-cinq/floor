import { useEffect, useState } from "react";
import type { StudioConnection } from "@/socket/studio-connection";

/** The experiment file as stored, read again when the id changes; `onRead` receives each fresh read. */
export function useReadExperiment(studio: StudioConnection, experimentId: string, onRead: (experiment: Record<string, unknown>) => void) {
  const [experiment, setExperiment] = useState<Record<string, unknown>>();

  useEffect(() => {
    let current = true;

    studio.readExperiment(experimentId).then(({ experiment: read }) => {
      if (!current) return;
      setExperiment(read);
      onRead(read);
    }, () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId]);

  return experiment;
}
