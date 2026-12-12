import { useEffect, useState } from "react";
import type { CellResult, CollectionView, ExperimentResults } from "@protocol";
import type { Permission } from "./PermissionChoice";
import type { StudioConnection } from "@/socket/studio-connection";

export type CellKey = { task: string; arm: string; replicate: number };
export type ExperimentCells = ReturnType<typeof useExperimentCells>;

type Results = Partial<Record<string, CellResult>>;

export const cellKeyOf = ({ task, arm, replicate }: CellKey) => `${task}/${arm}/rep-${replicate}`;

interface ExperimentStamp {
  collection: CollectionView;
  saves: number;
}

/** The results of an experiment's cells, kept current by the cells that finish, and the means to start one. A save or a change of the collection can change the station's version, so either asks for the results again. */
export function useExperimentCells(studio: StudioConnection, experimentId: string, stamp: ExperimentStamp) {
  const [results, setResults] = useState<Results>({});
  const [running, setRunning] = useState<string[]>([]);
  const [refusal, setRefusal] = useState<string>();
  const stopped = (key: string) => setRunning((before) => before.filter((other) => other !== key));

  useEffect(
    () =>
      studio.onExperimentCell(({ experiment_id: id, cell }) => {
        if (id !== experimentId) return;
        setResults((before) => ({ ...before, [cellKeyOf(cell)]: cell }));
        stopped(cellKeyOf(cell));
      }),
    [studio, experimentId],
  );

  useStoredResults(studio, experimentId, stamp, setResults);

  const run = (cell: CellKey, permission: Permission) => {
    setRefusal(undefined);
    setRunning((before) => [...before, cellKeyOf(cell)]);
    studio.runExperimentCell({ experimentId, ...cell, permission }).catch((error: Error) => {
      stopped(cellKeyOf(cell));
      setRefusal(error.message);
    });
  };

  return { results, running, refusal, run };
}

function useStoredResults(studio: StudioConnection, experimentId: string, { collection, saves }: ExperimentStamp, onRead: (results: Results) => void) {
  useEffect(() => {
    let current = true;

    void studio.experimentResults(experimentId).then((stored) => current && onRead(resultsNow(stored)), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, collection, saves, onRead]);
}

/** The results by cell of the station as it is now; none when only an older version has some. */
function resultsNow({ current, shown, cells }: ExperimentResults): Results {
  return shown === current ? Object.fromEntries(cells.map((cell) => [cellKeyOf(cell), cell])) : {};
}
