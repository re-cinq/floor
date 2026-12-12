import { useEffect, useState } from "react";
import type { CellResult } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";

export type CellKey = { task: string; arm: string; replicate: number };
export type Permission = CellResult["permission"];

export const cellKeyOf = ({ task, arm, replicate }: CellKey) => `${task}/${arm}/rep-${replicate}`;

/** The state a row shows: what the cell ended as, else running while its request is out, else not run. */
export function stateOf(result: CellResult | undefined, status: "running" | "idle"): string {
  if (result) return result.state === "done" ? `done: ${result.outcome ?? ""}` : `error: ${result.reason ?? ""}`;

  return status === "running" ? "running" : "not run";
}

/** The results of an experiment's cells, kept current by the cells that finish, and the means to start one. */
export function useExperimentCells(studio: StudioConnection, experimentId: string) {
  const [results, setResults] = useState<Partial<Record<string, CellResult>>>({});
  const [running, setRunning] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string>();

  useEffect(() => {
    let current = true;
    const keep = (cell: CellResult) => setResults((before) => ({ ...before, [cellKeyOf(cell)]: cell }));
    const stop = studio.onExperimentCell((frame) => frame.experiment_id === experimentId && keep(frame.cell));

    void studio.experimentCells(experimentId).then((cells) => current && cells.forEach(keep), () => undefined);

    return () => {
      current = false;
      stop();
    };
  }, [studio, experimentId]);

  const run = (cell: CellKey, permission: Permission) => {
    setRefusal(undefined);
    setRunning((before) => [...before, cellKeyOf(cell)]);
    studio.runExperimentCell({ experimentId, ...cell, permission }).catch((error: Error) => {
      setRunning((before) => before.filter((key) => key !== cellKeyOf(cell)));
      setRefusal(error.message);
    });
  };

  return { results, running, refusal, run };
}
