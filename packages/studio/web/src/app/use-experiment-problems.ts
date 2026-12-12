import { useEffect, useState } from "react";
import type { StudioConnection } from "@/socket/studio-connection";

/** What is wrong with the experiment as edited, validated again on every change; nothing until there is an experiment. */
export function useExperimentProblems(studio: StudioConnection, edited: Record<string, unknown> | undefined) {
  const [problems, setProblems] = useState<string[]>([]);
  const editedKey = JSON.stringify(edited);

  useEffect(() => {
    if (!editedKey) return;
    let current = true;

    studio.validateExperiment(JSON.parse(editedKey)).then((answer) => current && setProblems(answer.problems), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, editedKey]);

  return problems;
}
