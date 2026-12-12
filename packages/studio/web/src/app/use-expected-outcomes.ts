import { useEffect, useState } from "react";
import type { StudioConnection } from "@/socket/studio-connection";

/** The outcome each task expects, by task id. */
export type Expected = Partial<Record<string, string>>;

/** The outcome each task of the experiment expects, by task id. */
export function useExpectedOutcomes(studio: StudioConnection, experimentId: string): Expected {
  const [expected, setExpected] = useState<Expected>({});

  useEffect(() => {
    let current = true;

    void studio.readExperiment(experimentId).then(({ experiment }) => {
      const tasks = Array.isArray(experiment["tasks"]) ? (experiment["tasks"] as Record<string, string | undefined>[]) : [];

      if (current) setExpected(Object.fromEntries(tasks.map((task) => [task["id"], task["expected_outcome"]])));
    }, () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId]);

  return expected;
}
