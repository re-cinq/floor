import { useEffect, useState } from "react";
import type { EarlierAnswers } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";

export function useEarlierAnswers(controls: TestRunControls | undefined, line: string, node: string): EarlierAnswers {
  const [fetched, setFetched] = useState<{ key: string; answers: EarlierAnswers }>();
  const key = JSON.stringify([line, node]);

  useEffect(() => {
    let isCurrent = true;
    void controls?.earlierAnswers(line, node).then((answers) => isCurrent && setFetched({ key, answers }), () => undefined);

    return () => {
      isCurrent = false;
    };
  }, [controls, key]);

  return fetched?.key === key ? fetched.answers : [];
}
