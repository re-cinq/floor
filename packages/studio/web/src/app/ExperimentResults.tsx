import { useEffect, useState } from "react";
import type { CellResult, CollectionView, ExperimentResults as Results } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { parseFragment, selectionOf, withExactSelection } from "@/socket/fragment";

const MS_PER_SECOND = 1000;

interface ResultsStamp {
  collection: CollectionView;
  saves: number;
  cells: unknown;
}

/** What the experiment's cells came to, of one version of its station, with the means to look at another. */
export default function ExperimentResults({ studio, experimentId, stamp }: { studio: StudioConnection; experimentId: string; stamp: ResultsStamp }) {
  const [version, setVersion] = useState(() => parseFragment(window.location.hash).version);
  const { results, refusal } = useStoredVersion(studio, experimentId, version, stamp);
  const station = useStation(studio, experimentId, stamp.saves);

  if (refusal) return <p role="alert">{refusal}</p>;
  if (!results || results.versions.length === 0) return <p>No results yet</p>;

  const choose = (next: string) => {
    setVersion(next);
    window.history.replaceState(null, "", withExactSelection(window.location.hash, { ...selectionOf(parseFragment(window.location.hash)), version: next }));
  };

  return (
    <div>
      <label>
        Version
        <select value={results.shown} onChange={(event) => choose(event.target.value)}>
          {results.versions.map((entry) => (
            <option key={entry.version} value={entry.version}>{labelOf(entry, results.current)}</option>
          ))}
        </select>
      </label>
      {results.shown !== results.current && <p>These results are for an older version of {station}. The station has changed since.</p>}
      <CellsTable cells={results.cells} />
    </div>
  );
}

const labelOf = ({ version, cells, latest_at: latest }: Results["versions"][number], current: string) => `${version} · ${cells} cells · ${new Date(latest).toLocaleDateString()}${version === current ? " (current)" : ""}`;

function CellsTable({ cells }: { cells: CellResult[] }) {
  return (
    <table>
      <thead>
        <tr><th>Task</th><th>Model</th><th>Replicate</th><th>Result</th><th>Cost</th><th>Time</th></tr>
      </thead>
      <tbody>
        {cells.map((cell) => (
          <tr key={`${cell.task}/${cell.arm}/${cell.replicate}`}>
            <td>{cell.task}</td>
            <td>{cell.arm}</td>
            <td>{cell.replicate}</td>
            <td>{cell.outcome ?? cell.state}</td>
            <td>{cell.cost_usd === undefined ? "not stated" : `$${cell.cost_usd.toFixed(2)}`}</td>
            <td>{(cell.wall_ms / MS_PER_SECOND).toFixed(1)}s</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function useStoredVersion(studio: StudioConnection, experimentId: string, version: string | undefined, { collection, saves, cells }: ResultsStamp) {
  const [read, setRead] = useState<{ results?: Results; refusal?: string }>({});

  useEffect(() => {
    let current = true;

    void storedVersion(studio, experimentId, version).then(
      (results) => current && setRead({ results }),
      (error: Error) => current && setRead({ refusal: error.message }),
    );

    return () => {
      current = false;
    };
  }, [studio, experimentId, version, collection, saves, cells]);

  return read;
}

/** The results of the version asked for, or of the one the backend picks when that version has none, as an old address may name. */
function storedVersion(studio: StudioConnection, experimentId: string, version: string | undefined): Promise<Results> {
  return studio.experimentResults(experimentId, version).catch((error: Error) => (version === undefined ? Promise.reject(error) : studio.experimentResults(experimentId)));
}

function useStation(studio: StudioConnection, experimentId: string, saves: number) {
  const [station, setStation] = useState("");

  useEffect(() => {
    let current = true;

    void studio.readExperiment(experimentId).then(({ experiment }) => current && setStation(String(experiment.station ?? "")), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, saves]);

  return station;
}
