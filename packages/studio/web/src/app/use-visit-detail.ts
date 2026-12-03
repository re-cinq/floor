import { useEffect, useState } from "react";
import type { VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";

export function useVisitDetail(controls: TestRunControls | undefined, run: string, visit: string): VisitDetail | undefined {
  const [detail, setDetail] = useState<VisitDetail>();

  useEffect(() => {
    // A refused read leaves the inspector closed; the run screen shows its own refusals.
    let isCurrent = true;
    void controls?.readVisit(run, visit).then((read) => isCurrent && setDetail(read), () => undefined);

    return () => {
      isCurrent = false;
    };
  }, [controls, run, visit]);

  return detail?.visit === visit ? detail : undefined;
}
