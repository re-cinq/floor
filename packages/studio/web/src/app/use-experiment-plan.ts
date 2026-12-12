import { useEffect, useState } from "react";
import type { StudioConnection } from "@/socket/studio-connection";

type ExperimentPlanned = Awaited<ReturnType<StudioConnection["planExperiment"]>>;

/** What the experiment would run, asked for again when the id changes; a refusal carries its message instead of a plan. */
export function useExperimentPlan(studio: StudioConnection, experimentId: string) {
  const [plan, setPlan] = useState<ExperimentPlanned>();
  const [refusal, setRefusal] = useState<string>();

  useEffect(() => {
    let current = true;

    studio.planExperiment(experimentId).then(
      (planned) => current && setPlan(planned),
      (error: Error) => current && setRefusal(error.message),
    );

    return () => {
      current = false;
    };
  }, [studio, experimentId]);

  return { plan, refusal };
}
