import { useEffect, useState } from "react";
import type { ArmSummary, CellResult, CollectionView, ExperimentResults as Results, Summary } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import styles from "./experiment.module.css";
import CellProduced from "./CellProduced";
import ReportHeader, { type TaskShas } from "./ReportHeader";
import { armColoursOf } from "./experiment-charts/arm-colour";
import ScoreChart from "./experiment-charts/ScoreChart";
import SpreadChart from "./experiment-charts/SpreadChart";
import TaskChart from "./experiment-charts/TaskChart";
import QualityChart from "./experiment-charts/QualityChart";
import { formatUsd } from "./format-usd";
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
  const [rejudged, setRejudged] = useState(0);
  const { results, refusal } = useStoredVersion(studio, experimentId, version, { ...stamp, rejudged });
  const { station, line, expected, arms, tasks } = useAsked(studio, experimentId, stamp.saves);

  const colours = armColoursOf(arms);

  if (refusal) return <p role="alert">{refusal}</p>;
  if (!results || results.versions.length === 0) return <p>No results yet</p>;

  const choose = (next: string) => {
    setVersion(next);
    window.history.replaceState(null, "", withExactSelection(window.location.hash, { ...selectionOf(parseFragment(window.location.hash)), version: next }));
  };

  return (
    <div>
      <Controls results={results} onChoose={choose} />
      <ReportHeader subject={{ experimentId, line, station, arms, tasks }} results={results} />
      {results.shown !== results.current && <p>These results are for an older version of {station}. The station has changed since.</p>}
      <RankingTable summary={results.summary} colours={colours} />
      <Charts results={results} colours={colours} />
      <CellsTable cells={results.cells} expected={expected} studio={studio} experimentId={experimentId} onJudged={() => setRejudged((count) => count + 1)} />
      <p>Judge cost: {formatUsd(results.judge_cost_usd)}</p>
    </div>
  );
}

/** The Version dropdown and the means to print the report; there is nothing to print before a cell is done. */
function Controls({ results, onChoose }: { results: Results; onChoose: (version: string) => void }) {
  const printable = results.cells.some((cell) => cell.state === "done");

  return (
    <div className={styles.controls}>
      <label>
        Version
        <select value={results.shown} onChange={(event) => onChoose(event.target.value)}>
          {results.versions.map((entry) => (
            <option key={entry.version} value={entry.version}>{labelOf(entry, results.current)}</option>
          ))}
        </select>
      </label>
      <button type="button" className={styles.quiet} disabled={!printable} title={printable ? undefined : "Nothing to export yet"} onClick={() => window.print()}>Export PDF</button>
    </div>
  );
}

const summaryArmNames = ({ summary }: Results) => summary.arms.map((arm) => arm.arm);

/** The pictures of the ranking; none while no cell is done. */
function Charts({ results, colours }: { results: Results; colours: Record<string, string> }) {
  if (!results.cells.some((cell) => cell.state === "done")) return null;

  return (
    <>
      <QualityChart arms={results.summary.arms} colours={colours} axis="cost" />
      <QualityChart arms={results.summary.arms} colours={colours} axis="time" />
      <ScoreChart summary={results.summary} colours={colours} />
      <SpreadChart arms={results.summary.arms} cells={results.cells} colours={colours} />
      <TaskChart arms={summaryArmNames(results)} cells={results.cells} colours={colours} />
    </>
  );
}

const labelOf = ({ version, cells, latest_at: latest }: Results["versions"][number], current: string) => `${version} · ${cells} cells · ${new Date(latest).toLocaleDateString()}${version === current ? " (current)" : ""}`;

/** The arms of the version in rank order, and the weights that ranked them. */
function RankingTable({ summary, colours }: { summary: Summary; colours: Record<string, string> }) {
  const { weights } = summary;

  return (
    <>
      <table className={styles.cells}>
        <thead>
          <tr><th>Rank</th><th>Model</th><th>Cells</th><th>Worked</th><th>Judge</th><th>Cost</th><th>Time</th><th>Cost per working result</th><th>Score</th></tr>
        </thead>
        <tbody>
          {[...summary.arms].sort((first, second) => first.rank - second.rank).map((arm) => <ArmRow key={arm.arm} arm={arm} colour={colours[arm.arm]} />)}
        </tbody>
      </table>
      <p>{`Weights: quality ${weights.quality}, cost ${weights.cost}, time ${weights.time}`}</p>
    </>
  );
}

function ArmRow({ arm, colour }: { arm: ArmSummary; colour: string | undefined }) {
  return (
    <tr>
      <td>{arm.rank}</td>
      <td>{colour && <span className={styles.swatch} style={{ backgroundColor: colour }} />}{arm.few ? `${arm.arm} few cells` : arm.arm}</td>
      <td>{cellsOf(arm)}</td>
      <td>{workedOf(arm)}</td>
      <td>{arm.judge_mean === null ? "–" : arm.judge_mean.toFixed(1)}</td>
      <td>{arm.cost_usd === null ? "unpriced" : spreadOf(arm.cost_usd, formatUsd)}</td>
      <td>{spreadOf(arm.wall_ms, seconds)}</td>
      <td>{costPerWorkingOf(arm)}</td>
      <td>{arm.score.toFixed(2)}</td>
    </tr>
  );
}

const cellsOf = ({ cells, errors }: ArmSummary) => (errors > 0 ? `${cells} · ${errors} ${errors === 1 ? "error" : "errors"}` : String(cells));
const workedOf = ({ cells, working }: ArmSummary) => (cells === 0 ? "–" : `${Math.round((working / cells) * PERCENT)}%`);
const seconds = (millis: number) => `${(millis / MS_PER_SECOND).toFixed(1)}s`;

/** The median with the quartiles under it. */
function spreadOf({ p25, median, p75 }: { p25: number; median: number; p75: number }, format: (value: number) => string) {
  return (
    <>
      {format(median)}
      <br />
      <small>{format(p25)}–{format(p75)}</small>
    </>
  );
}

function costPerWorkingOf({ cost_usd: cost, cost_per_working_usd: perWorking }: ArmSummary): string {
  if (cost === null) return "unpriced";

  return perWorking === null ? "–" : formatUsd(perWorking);
}

interface TableProps {
  cells: CellResult[];
  expected: Expected;
  studio: StudioConnection;
  experimentId: string;
  onJudged: () => void;
}

const keyOf = (cell: CellResult) => `${cell.task}/${cell.arm}/${cell.replicate}`;

function CellsTable({ cells, expected, studio, experimentId, onJudged }: TableProps) {
  const [opened, setOpened] = useState<string>();
  const openedCell = cells.find((cell) => keyOf(cell) === opened);

  return (
    <>
      <table className={styles.cells}>
        <thead>
          <tr><th>Task</th><th>Model</th><th>Replicate</th><th>Outcome</th><th>Files</th><th>Acceptance</th><th>Checks</th><th>Cost</th><th>Time</th><th>Judge</th></tr>
        </thead>
      <tbody>
        {cells.map((cell) => (
          <tr key={keyOf(cell)}>
            <td><button type="button" className={styles.state} onClick={() => setOpened(keyOf(cell))}>{cell.task}</button></td>
            <td>{cell.arm}</td>
            <td>{cell.replicate}</td>
            <td>{outcomeOf(cell, expected[cell.task])}</td>
            <td>{filesOf(cell)}</td>
            <td>{acceptanceOf(cell)}</td>
            <td>{checksOf(cell)}</td>
            <td>{cell.cost_usd === undefined ? "not stated" : formatUsd(cell.cost_usd)}</td>
            <td>{(cell.wall_ms / MS_PER_SECOND).toFixed(1)}s</td>
            <td>{judgeOf(cell)}</td>
          </tr>
        ))}
      </tbody>
      </table>
      {openedCell && <OpenedCell cell={openedCell} studio={studio} experimentId={experimentId} onJudged={onJudged} />}
    </>
  );
}

/** What the opened cell came to beyond its row: the judge's verdict and the files its station produced. */
function OpenedCell({ cell, studio, experimentId, onJudged }: { cell: CellResult; studio: StudioConnection; experimentId: string; onJudged: () => void }) {
  return (
    <div className={styles.openedCell}>
      <JudgeDetail cell={cell} studio={studio} experimentId={experimentId} onJudged={onJudged} />
      <CellProduced studio={studio} experimentId={experimentId} cell={cell} />
    </div>
  );
}

const GRADES = ["correctness", "completeness", "closeness"] as const;

/** The mean of the grades the judge stated to one decimal, `error`, or a dash when nothing was judged. */
function judgeOf({ judge }: CellResult): string {
  if (!judge) return "–";
  if ("error" in judge) return "error";
  const stated = GRADES.flatMap((grade) => judge[grade] ?? []);

  return (stated.reduce((sum, grade) => sum + grade, 0) / stated.length).toFixed(1);
}

/** What the judge said of the opened cell, with the means to ask again after an error. */
function JudgeDetail({ cell, studio, experimentId, onJudged }: { cell: CellResult; studio: StudioConnection; experimentId: string; onJudged: () => void }) {
  const { judge } = cell;
  const again = () => void studio.judgeExperimentCell(experimentId, { task: cell.task, arm: cell.arm, replicate: cell.replicate }).then(onJudged, () => undefined);

  if (!judge) return <p>{cell.task} was not judged.</p>;

  return (
    <section className={styles.judge}>
      <h3>Judge of {cell.task}</h3>
      {"error" in judge ? (
        <>
          <p>{judge.error}</p>
          <button type="button" onClick={again}>Judge again</button>
        </>
      ) : (
        <>
          {GRADES.map((grade) => judge[grade] !== undefined && <p key={grade}>{grade}: {judge[grade]}</p>)}
          <p>{judge.rationale}</p>
        </>
      )}
      {judge.cost_usd !== undefined && <p>Judge cost: {formatUsd(judge.cost_usd)}</p>}
    </section>
  );
}

/** What the cell came to, against the outcome its task expects when it names one. */
function outcomeOf(cell: CellResult, expected: string | undefined): string {
  if (cell.state === "error") return `error: ${cell.reason ?? ""}`;

  return `${cell.outcome ?? ""}${expectationOf(cell, expected)}${cleanupOf(cell)}`;
}

/** That the cluster branch of a scored cell stayed on the remote, and why. */
function cleanupOf({ cleanup_error: error }: CellResult): string {
  return error ? `, branch not deleted: ${error}` : "";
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

function useStoredVersion(studio: StudioConnection, experimentId: string, version: string | undefined, { collection, saves, cells, rejudged }: ResultsStamp & { rejudged: number }) {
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
  }, [studio, experimentId, version, collection, saves, cells, rejudged]);

  return read;
}

/** The results of the version asked for, or of the one the backend picks when that version has none, as an old address may name. */
function storedVersion(studio: StudioConnection, experimentId: string, version: string | undefined): Promise<Results> {
  return studio.experimentResults(experimentId, version).catch((error: Error) => (version === undefined ? Promise.reject(error) : studio.experimentResults(experimentId)));
}

interface Asked {
  station: string;
  line: string;
  expected: Expected;
  arms: string[];
  tasks: TaskShas[];
}

const NOT_ASKED: Asked = { station: "", line: "", expected: {}, arms: [], tasks: [] };

/** The line, station, arms, tasks and expected outcomes, as the saved experiment names them. */
function useAsked(studio: StudioConnection, experimentId: string, saves: number) {
  const [asked, setAsked] = useState<Asked>(NOT_ASKED);

  useEffect(() => {
    let current = true;

    void studio.readExperiment(experimentId).then(
      ({ experiment }) => current && setAsked({ station: String(experiment.station ?? ""), line: String(experiment.line ?? ""), expected: expectedOf(experiment.tasks), arms: armNamesOf(experiment.arms), tasks: taskShasOf(experiment.tasks) }),
      () => undefined,
    );

    return () => {
      current = false;
    };
  }, [studio, experimentId, saves]);

  return asked;
}

/** The commits each task starts from and is compared with, in file order. */
function taskShasOf(tasks: unknown): TaskShas[] {
  const named = Array.isArray(tasks) ? (tasks as Partial<Record<string, string>>[]) : [];

  return named.flatMap((task) => (task.id === undefined ? [] : [{ id: task.id, startSha: task.start_sha, referenceSha: task.reference_sha }]));
}

function expectedOf(tasks: unknown): Expected {
  const named = Array.isArray(tasks) ? (tasks as Partial<Record<string, string>>[]) : [];

  return Object.fromEntries(named.map((task) => [task.id, task.expected_outcome]));
}

/** The models of the experiment's arms, in file order. */
function armNamesOf(arms: unknown): string[] {
  const named = Array.isArray(arms) ? (arms as Partial<Record<string, string>>[]) : [];

  return named.flatMap((arm) => (arm.model === undefined ? [] : [arm.model]));
}
