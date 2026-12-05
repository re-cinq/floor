import { useEffect, useState } from "react";
import type { EarlierAnswers } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";

export function useEarlierAnswers(controls: TestRunControls | undefined, line: string, node: string): EarlierAnswers {
  const [earlier, setEarlier] = useState<EarlierAnswers>([]);

  useEffect(() => {
    let isCurrent = true;
    void controls?.earlierAnswers(line, node).then((answers) => isCurrent && setEarlier(answers), () => undefined);

    return () => {
      isCurrent = false;
    };
  }, [controls, line, node]);

  return earlier;
}
