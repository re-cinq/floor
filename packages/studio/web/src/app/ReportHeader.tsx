import type { CellResult, ExperimentResults as Results } from "@protocol";
import styles from "./experiment.module.css";

export const SHA_PREFIX_LENGTH = 12;

export interface TaskShas {
  id: string;
  startSha: string | undefined;
  referenceSha: string | undefined;
}

export interface ReportSubject {
  experimentId: string;
  line: string;
  station: string;
  arms: string[];
  tasks: TaskShas[];
}

const uniqueOf = (values: (string | undefined)[]) => [...new Set(values.flatMap((value) => (value === undefined ? [] : [value])))].sort();
const listOf = (values: string[]) => (values.length === 0 ? "–" : values.join(", "));
const shortOf = (sha: string | undefined) => (sha === undefined ? "–" : sha.slice(0, SHA_PREFIX_LENGTH));
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`;

/** What the printed report was made of, so a PDF reads without Studio: shown only when printing. */
export default function ReportHeader({ subject, results }: { subject: ReportSubject; results: Results }) {
  const { weights } = results.summary;
  const { cells } = results;
  const errors = cells.filter((cell) => cell.state === "error").length;
  const counts = [plural(cells.length, "cell"), ...(errors > 0 ? [plural(errors, "error")] : [])].join(", ");

  return (
    <header className={styles.reportHeader}>
      <h3>{subject.experimentId}</h3>
      <p>{`Line ${subject.line}, station ${subject.station}`}</p>
      <p>{`Version ${results.shown} (${results.shown === results.current ? "current" : "older version"})`}</p>
      <p>{`Printed ${new Date().toLocaleString()}`}</p>
      {" "}
      <p>{`Ranked by quality ${weights.quality}, cost ${weights.cost}, time ${weights.time}`}</p>
      {" "}
      <p>{counts}</p>
      {" "}
      <Fingerprint subject={subject} cells={cells} />
    </header>
  );
}

function Fingerprint({ subject, cells }: { subject: ReportSubject; cells: CellResult[] }) {
  return (
    <>
      <table className={styles.cells} aria-hidden="true">
        <thead>
          <tr><th>Arm</th><th>Effort</th><th>CLI versions</th></tr>
        </thead>
        <tbody>
          {subject.arms.map((arm) => {
            const seen = cells.filter((cell) => cell.arm === arm).map((cell) => cell.fingerprint);

            return <tr key={arm}><td>{arm}</td><td>{listOf(uniqueOf(seen.map((print) => print.effort)))}</td><td>{listOf(uniqueOf(seen.map((print) => print.cli_version)))}</td></tr>;
          })}
        </tbody>
      </table>
      <table className={styles.cells} aria-hidden="true">
        <thead>
          <tr><th>Task</th><th>Start</th><th>Reference</th></tr>
        </thead>
        <tbody>
          {subject.tasks.map((task) => <tr key={task.id}><td>{task.id}</td><td>{shortOf(task.startSha)}</td><td>{shortOf(task.referenceSha)}</td></tr>)}
        </tbody>
      </table>
    </>
  );
}
