import { useEffect, useState } from "react";
import type { VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { withTurn } from "./with-turn";

type VisitOutcome = { detail: VisitDetail } | { refusal: string };
export type VisitAnswer = { visit: string } & VisitOutcome;

export function useVisitAnswer(controls: TestRunControls | undefined, run: string, row: { id: string; report: unknown } | undefined): VisitAnswer | undefined {
  const [answer, setAnswer] = useState<VisitAnswer>();
  const visit = row?.id ?? "";
  const reportKey = JSON.stringify(row?.report);

  useEffect(() => {
    if (!visit) return undefined;
    let isCurrent = true;
    const answerWith = (outcome: VisitOutcome) => isCurrent && setAnswer({ visit, ...outcome });
    void controls?.readVisit(run, visit).then((detail) => answerWith({ detail }), (error: Error) => answerWith({ refusal: error.message }));

    return () => {
      isCurrent = false;
    };
  }, [controls, run, visit, reportKey]);

  useEffect(() => controls?.turns((turn) => setAnswer((held) => withTurn(held, run, turn))), [controls, run]);

  return answer?.visit === visit ? answer : undefined;
}
