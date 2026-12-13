import { useEffect, useState } from "react";
import type { CollectionView, Progress } from "@protocol";
import type { Permission } from "./PermissionChoice";
import type { StudioConnection } from "@/socket/studio-connection";

export type ExperimentRun = ReturnType<typeof useExperimentRun>;

interface RunStamp {
  collection: CollectionView;
  saves: number;
}

/** How far the run of an experiment has got, and the means to start, rerun and cancel it. Asked for again when the collection changes, and replaced by every push. */
export function useExperimentRun(studio: StudioConnection, experimentId: string, stamp: RunStamp) {
  const [progress, setProgress] = useState<Progress>();
  const [refusal, setRefusal] = useState<string>();
  const older = useOnlyOlder(studio, experimentId, stamp);

  useEffect(() => {
    let current = true;

    void studio.experimentProgress(experimentId).then((asked) => current && setProgress(asked), () => undefined);
    const stop = studio.onExperimentProgress((frame) => {
      if (frame.progress.experiment_id === experimentId) setProgress(frame.progress);
    });

    return () => {
      current = false;
      stop();
    };
  }, [studio, experimentId, stamp.collection, stamp.saves]);

  const ask = (asked: Promise<unknown>) => {
    setRefusal(undefined);
    asked.catch((error: Error) => setRefusal(error.message));
  };

  return {
    progress,
    older,
    refusal,
    start: (permission: Permission) => ask(studio.startExperiment(experimentId, permission)),
    rerunErrors: (permission: Permission) => ask(studio.rerunExperimentErrors(experimentId, permission)),
    cancel: () => ask(studio.cancelExperiment(experimentId)),
  };
}

/** Whether the only results are those of an older version of the station. */
function useOnlyOlder(studio: StudioConnection, experimentId: string, { collection, saves }: RunStamp): boolean {
  const [older, setOlder] = useState(false);

  useEffect(() => {
    let current = true;

    void studio.experimentResults(experimentId).then(({ current: now, shown, cells }) => current && setOlder(shown !== now && cells.length > 0), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, collection, saves]);

  return older;
}
