import { useEffect, useState } from "react";
import RunTranscript from "./RunTranscript";
import type { CellKey } from "./use-experiment-cells";
import type { RunOutput } from "./use-run";
import type { StudioConnection } from "@/socket/studio-connection";

/** What the agent printed in one finished cell, in the transcript the Run tab uses. */
export default function CellTranscript({ studio, experimentId, cell }: { studio: StudioConnection; experimentId: string; cell: CellKey }) {
  const [lines, setLines] = useState<RunOutput[] | undefined>();
  const { task, arm, replicate } = cell;

  useEffect(() => {
    setLines(undefined);
    let current = true;

    void studio.experimentTranscript(experimentId, { task, arm, replicate }).then((read) => current && setLines(read.lines), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, task, arm, replicate]);

  return lines === undefined ? null : <RunTranscript lines={lines} />;
}
