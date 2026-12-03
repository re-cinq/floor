import { useEffect, useState } from "react";
import type { VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";

type VisitOutcome = { detail: VisitDetail } | { refusal: string };
export type VisitAnswer = { visit: string } & VisitOutcome;

export function useVisitAnswer(controls: TestRunControls | undefined, run: string, visit: string): VisitAnswer | undefined {
  const [answer, setAnswer] = useState<VisitAnswer>();

  useEffect(() => {
    let isCurrent = true;
    const answerWith = (outcome: VisitOutcome) => isCurrent && setAnswer({ visit, ...outcome });
    void controls?.readVisit(run, visit).then((detail) => answerWith({ detail }), (error: Error) => answerWith({ refusal: error.message }));

    return () => {
      isCurrent = false;
    };
  }, [controls, run, visit]);

  return answer?.visit === visit ? answer : undefined;
}
