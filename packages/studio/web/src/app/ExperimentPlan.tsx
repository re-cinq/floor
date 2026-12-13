import { useState } from "react";
import type { Progress } from "@protocol";
import CellDiff from "./CellDiff";
import CellTranscript from "./CellTranscript";
import CheckTasks from "./CheckTasks";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import styles from "./experiment.module.css";
import { cellKeyOf, type CellKey, type ExperimentCells } from "./use-experiment-cells";
import RunControls from "./RunControls";
import type { ExperimentRun } from "./use-experiment-run";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

type Plan = NonNullable<ReturnType<typeof useExperimentPlan>["plan"]>;

interface ExperimentPlanProps {
  studio: StudioConnection;
  experimentId: string;
  cells: ExperimentCells;
  run: ExperimentRun;
  unsaved?: boolean;
}

/** The cells an experiment would run, how many, the most it could cost, and what each one came to. */
export default function ExperimentPlan({ studio, experimentId, cells, run, unsaved }: ExperimentPlanProps) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);
  const [opened, setOpened] = useState<CellKey>();

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  return (
    <div className={styles.editor}>
      <PlanSummary plan={plan} />
      <CheckTasks studio={studio} experimentId={experimentId} />
      <PlannedCells plan={plan} cells={cells} run={run} onOpen={setOpened} />
      {opened && cells.results[cellKeyOf(opened)] && (
        <>
          <CellDiff studio={studio} experimentId={experimentId} cell={opened} />
          <CellTranscript studio={studio} experimentId={experimentId} cell={opened} />
        </>
      )}
    </div>
  );
}

function PlanSummary({ plan }: { plan: Plan }) {
  const { unpriced } = plan.estimate;

  return (
    <>
      <p>{plan.count} cells</p>
      {unpriced.length > 0 && <p>No price for {unpriced.join(", ")}: their cost is not known</p>}
      <p>{estimateOf(plan.estimate)}</p>
    </>
  );
}

function estimateOf({ waves, maxCostUsd, costUsd }: Plan["estimate"]): string {
  const most = maxCostUsd.toFixed(2);

  if (costUsd === undefined) return `Estimate: ${waves} waves, at most $${most}`;

  return `Estimate: about $${costUsd.toFixed(2)}, at most $${most}`;
}

function PlannedCells({ plan, cells, run, onOpen }: { plan: Plan; cells: ExperimentCells; run: ExperimentRun; onOpen: (cell: CellKey) => void }) {
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const states = new Map((run.progress?.cells ?? []).map((cell) => [cellKeyOf(cell), cell]));
  const refusal = run.refusal ?? cells.refusal;

  return (
    <>
      <PermissionChoice value={permission} onChange={setPermission} />
      <RunControls run={run} permission={permission} total={plan.count} />
      {refusal && <p role="alert">{refusal}</p>}
      <table className={styles.cells}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);

            return <CellRow key={key} cell={cell} progress={states.get(key)} onOpen={() => onOpen(cell)} />;
          })}
        </tbody>
      </table>
    </>
  );
}

type CellProgress = Progress["cells"][number];

function CellRow({ cell, progress, onOpen }: { cell: CellKey; progress: CellProgress | undefined; onOpen: () => void }) {
  const state = progress?.state ?? "waiting";
  const text = textOf(progress);
  const finished = state === "done" || state === "error";

  return (
    <tr>
      <td>{cell.task}</td>
      <td>{cell.arm}</td>
      <td>{cell.replicate}</td>
      <td data-state={state}>{finished ? <button type="button" className={styles.state} title="Open the diff and the transcript" onClick={onOpen}>{text}</button> : text}</td>
    </tr>
  );
}

function textOf(progress: CellProgress | undefined): string {
  if (progress?.state === "error" && progress.reason) return `error: ${progress.reason}`;

  return progress?.state ?? "waiting";
}
