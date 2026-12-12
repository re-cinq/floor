import { useState } from "react";
import type { CellResult } from "@protocol";
import CellDiff from "./CellDiff";
import CellTranscript from "./CellTranscript";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import styles from "./experiment.module.css";
import { cellKeyOf, type CellKey, type ExperimentCells } from "./use-experiment-cells";
import { useExpectedOutcomes, type Expected } from "./use-expected-outcomes";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

const PERCENT = 100;

type Plan = NonNullable<ReturnType<typeof useExperimentPlan>["plan"]>;

interface ExperimentPlanProps {
  studio: StudioConnection;
  experimentId: string;
  cells: ExperimentCells;
  unsaved?: boolean;
}

/** The cells an experiment would run, how many, the most it could cost, and what each one came to. */
export default function ExperimentPlan({ studio, experimentId, cells, unsaved }: ExperimentPlanProps) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);
  const [opened, setOpened] = useState<CellKey>();

  const expected = useExpectedOutcomes(studio, experimentId);

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  return (
    <div className={styles.editor}>
      <PlanSummary plan={plan} />
      <PlannedCells plan={plan} cells={cells} expected={expected} onOpen={setOpened} />
      <OpenedCell studio={studio} experimentId={experimentId} cells={cells} opened={opened} />
    </div>
  );
}

/** The patch and the transcript of the cell opened, once it has a result. */
function OpenedCell({ studio, experimentId, cells, opened }: { studio: StudioConnection; experimentId: string; cells: ExperimentCells; opened: CellKey | undefined }) {
  if (!opened || !cells.results[cellKeyOf(opened)]) return null;

  return (
    <>
      <CellDiff studio={studio} experimentId={experimentId} cell={opened} />
      <CellTranscript studio={studio} experimentId={experimentId} cell={opened} />
    </>
  );
}

function PlanSummary({ plan }: { plan: Plan }) {
  const { waves, maxCostUsd, unpriced } = plan.estimate;

  return (
    <>
      <p>{plan.count} cells</p>
      {unpriced.length > 0 && <p>No price for {unpriced.join(", ")}: their cost is not known</p>}
      <p>Estimate: {waves} waves, at most ${maxCostUsd.toFixed(2)}</p>
    </>
  );
}

function PlannedCells({ plan, cells, expected, onOpen }: { plan: Plan; cells: ExperimentCells; expected: Expected; onOpen: (cell: CellKey) => void }) {
  const [permission, setPermission] = useState<Permission>("acceptEdits");

  return (
    <>
      <PermissionChoice value={permission} onChange={setPermission} />
      {cells.refusal && <p role="alert">{cells.refusal}</p>}
      <table className={styles.cells}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th><th>Outcome</th><th>Files</th><th></th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);

            return <CellRow key={key} cell={cell} result={cells.results[key]} expected={expected[cell.task]} status={cells.running.includes(key) ? "running" : "not run"} onOpen={() => onOpen(cell)} onRun={() => cells.run(cell, permission)} />;
          })}
        </tbody>
      </table>
    </>
  );
}

interface CellRowProps {
  cell: CellKey;
  result: CellResult | undefined;
  /** The outcome the task expects, when it says. */
  expected: string | undefined;
  /** What the row says while the cell has no result. */
  status: "running" | "not run";
  onOpen: () => void;
  onRun: () => void;
}

function CellRow({ cell, result, expected, status, onOpen, onRun }: CellRowProps) {
  return (
    <tr>
      <td>{cell.task}</td>
      <td>{cell.arm}</td>
      <td>{cell.replicate}</td>
      <td>{result ? <button type="button" className={styles.state} title="Open the transcript" onClick={onOpen}>{endOf(result)}</button> : status}</td>
      <td>{outcomeNote(result, expected)}</td>
      <td><FilesNote result={result} /></td>
      <td><button type="button" className={styles.quiet} disabled={status === "running" || result !== undefined} onClick={onRun}>Run</button></td>
    </tr>
  );
}

function endOf({ state, outcome = "", reason = "" }: CellResult): string {
  return state === "done" ? `done: ${outcome}` : `error: ${reason}`;
}

/** How the cell's outcome stands against the one its task expects; nothing when it has none to compare. */
function outcomeNote(result: CellResult | undefined, expected?: string): string {
  if (result?.outcome_matches === undefined) return "";

  return result.outcome_matches ? `${result.outcome}, as expected` : `${result.outcome}, expected ${expected}`;
}

function FilesNote({ result }: { result: CellResult | undefined }) {
  const reference = result?.reference;

  if (!reference) return <>–</>;

  return (
    <>
      <span>{`${Math.round(reference.jaccard_files * PERCENT)}% of the reference's files`}</span> <span>{`+${reference.additions} -${reference.deletions}`}</span>
    </>
  );
}
