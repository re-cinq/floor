import { useState } from "react";
import type { CellResult } from "@protocol";
import CellTranscript from "./CellTranscript";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import styles from "./experiment.module.css";
import { cellKeyOf, type CellKey, type ExperimentCells } from "./use-experiment-cells";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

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

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  return (
    <div className={styles.editor}>
      <PlanSummary plan={plan} />
      <CheckTasks studio={studio} experimentId={experimentId} />
      <PlannedCells plan={plan} cells={cells} onOpen={setOpened} />
      {opened && cells.results[cellKeyOf(opened)] && <CellTranscript studio={studio} experimentId={experimentId} cell={opened} />}
    </div>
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

/** A quiet button that asks which tasks have acceptance tests that already pass at the start, and warns of each; Plan and Run still work. */
function CheckTasks({ studio, experimentId }: { studio: StudioConnection; experimentId: string }) {
  const [invalid, setInvalid] = useState<string[]>([]);
  const check = () => studio.checkExperimentTasks(experimentId).then((tasks) => setInvalid(tasks.filter(({ red }) => !red).map(({ task }) => task)));

  return (
    <>
      <button type="button" className={styles.quiet} onClick={() => void check()}>Check tasks</button>
      {invalid.map((task) => <p key={task}>task {task} is not valid: its acceptance tests already pass at the start</p>)}
    </>
  );
}

function PlannedCells({ plan, cells, onOpen }: { plan: Plan; cells: ExperimentCells; onOpen: (cell: CellKey) => void }) {
  const [permission, setPermission] = useState<Permission>("acceptEdits");

  return (
    <>
      <PermissionChoice value={permission} onChange={setPermission} />
      {cells.refusal && <p role="alert">{cells.refusal}</p>}
      <table className={styles.cells}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th><th>Acceptance</th><th></th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);

            return <CellRow key={key} cell={cell} result={cells.results[key]} status={cells.running.includes(key) ? "running" : "not run"} onOpen={() => onOpen(cell)} onRun={() => cells.run(cell, permission)} />;
          })}
        </tbody>
      </table>
    </>
  );
}

interface CellRowProps {
  cell: CellKey;
  result: CellResult | undefined;
  /** What the row says while the cell has no result. */
  status: "running" | "not run";
  onOpen: () => void;
  onRun: () => void;
}

function CellRow({ cell, result, status, onOpen, onRun }: CellRowProps) {
  return (
    <tr>
      <td>{cell.task}</td>
      <td>{cell.arm}</td>
      <td>{cell.replicate}</td>
      <td>{result ? <button type="button" className={styles.state} title="Open the transcript" onClick={onOpen}>{endOf(result)}</button> : status}</td>
      <td>{acceptanceOf(result)}</td>
      <td><button type="button" className={styles.quiet} disabled={status === "running" || result !== undefined} onClick={onRun}>Run</button></td>
    </tr>
  );
}

function endOf({ state, outcome = "", reason = "" }: CellResult): string {
  return state === "done" ? `done: ${outcome}` : `error: ${reason}`;
}

function acceptanceOf(result: CellResult | undefined): string {
  const acceptance = result?.acceptance;

  if (acceptance === undefined) return "–";
  if (!acceptance.red_on_base) return "task not valid";

  return acceptance.passed ? "passed" : "failed";
}
