import { useEffect, useState } from "react";
import type { VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";

export interface VisitAnswer {
  visit: string;
  detail?: VisitDetail;
  refusal?: string;
}

export function useVisitDetail(controls: TestRunControls | undefined, run: string, visit: string): VisitAnswer | undefined {
  const [answer, setAnswer] = useState<VisitAnswer>();

  useEffect(() => {
    let isCurrent = true;
    const answerWith = (fields: Omit<VisitAnswer, "visit">) => isCurrent && setAnswer({ visit, ...fields });
    void controls?.readVisit(run, visit).then((detail) => answerWith({ detail }), (error: Error) => answerWith({ refusal: error.message }));

    return () => {
      isCurrent = false;
    };
  }, [controls, run, visit]);

  return answer?.visit === visit ? answer : undefined;
}
