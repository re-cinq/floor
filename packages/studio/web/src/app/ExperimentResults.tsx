import { useEffect, useState } from "react";
import type { CellResult, CollectionView, ExperimentResults as Results } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import styles from "./experiment.module.css";
import { parseFragment, selectionOf, withExactSelection } from "@/socket/fragment";

const MS_PER_SECOND = 1000;
const PERCENT = 100;

/** The outcome each task expects, by task id. */
type Expected = Partial<Record<string, string>>;

interface ResultsStamp {
  collection: CollectionView;
  saves: number;
  cells: unknown;
}

/** What the experiment's cells came to, of one version of its station, with the means to look at another. */
export default function ExperimentResults({ studio, experimentId, stamp }: { studio: StudioConnection; experimentId: string; stamp: ResultsStamp }) {
  const [version, setVersion] = useState(() => parseFragment(window.location.hash).version);
  const { results, refusal } = useStoredVersion(studio, experimentId, version, stamp);
  const { station, expected } = useAsked(studio, experimentId, stamp.saves);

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
      <CellsTable cells={results.cells} expected={expected} />
    </div>
  );
}

const labelOf = ({ version, cells, latest_at: latest }: Results["versions"][number], current: string) => `${version} · ${cells} cells · ${new Date(latest).toLocaleDateString()}${version === current ? " (current)" : ""}`;

function CellsTable({ cells, expected }: { cells: CellResult[]; expected: Expected }) {
  return (
    <table className={styles.cells}>
      <thead>
        <tr><th>Task</th><th>Model</th><th>Replicate</th><th>Outcome</th><th>Files</th><th>Acceptance</th><th>Checks</th><th>Cost</th><th>Time</th></tr>
      </thead>
      <tbody>
        {cells.map((cell) => (
          <tr key={`${cell.task}/${cell.arm}/${cell.replicate}`}>
            <td>{cell.task}</td>
            <td>{cell.arm}</td>
            <td>{cell.replicate}</td>
            <td>{outcomeOf(cell, expected[cell.task])}</td>
            <td>{filesOf(cell)}</td>
            <td>{acceptanceOf(cell)}</td>
            <td>{checksOf(cell)}</td>
            <td>{cell.cost_usd === undefined ? "not stated" : `$${cell.cost_usd.toFixed(2)}`}</td>
            <td>{(cell.wall_ms / MS_PER_SECOND).toFixed(1)}s</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What the cell came to, against the outcome its task expects when it names one. */
function outcomeOf(cell: CellResult, expected: string | undefined): string {
  return cell.state === "error" ? `error: ${cell.reason ?? ""}` : `${cell.outcome ?? ""}${expectationOf(cell, expected)}`;
}

function expectationOf({ outcome_matches: matches }: CellResult, expected = "another outcome"): string {
  if (matches === undefined) return "";

  return matches ? ", as expected" : `, expected ${expected}`;
}

/** How close the cell's files are to the reference's, or why that is not known. */
function filesOf({ reference, score_error: scoreError }: CellResult): string {
  if (scoreError) return `not scored: ${scoreError}`;
  if (!reference) return "–";

  return `${Math.round(reference.jaccard_files * PERCENT)}% of the reference's files +${reference.additions} -${reference.deletions}`;
}

/** What the acceptance tests of the reference said of the cell, or why they could not run. */
function acceptanceOf({ acceptance, acceptance_error: error }: CellResult): string {
  if (error) return `not scored: ${error}`;
  if (!acceptance) return "–";
  if (!acceptance.red_on_base) return "task not valid";

  return acceptance.passed ? "passed" : "failed";
}

/** How many of the subject's checks the cell passed, or that its install failed. */
function checksOf({ checks }: CellResult): string {
  if (!checks) return "–";
  if (checks.setup?.passed === false) return "install failed";

  const { checks: ran } = checks;

  return `${ran.filter((check) => check.passed).length} of ${ran.length}`;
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

/** The station and the expected outcomes, as the saved experiment names them. */
function useAsked(studio: StudioConnection, experimentId: string, saves: number) {
  const [asked, setAsked] = useState<{ station: string; expected: Expected }>({ station: "", expected: {} });

  useEffect(() => {
    let current = true;

    void studio.readExperiment(experimentId).then(({ experiment }) => current && setAsked({ station: String(experiment.station ?? ""), expected: expectedOf(experiment.tasks) }), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, saves]);

  return asked;
}

function expectedOf(tasks: unknown): Expected {
  const named = Array.isArray(tasks) ? (tasks as Partial<Record<string, string>>[]) : [];

  return Object.fromEntries(named.map((task) => [task.id, task.expected_outcome]));
}
