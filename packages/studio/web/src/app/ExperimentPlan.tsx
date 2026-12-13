import { useState } from "react";
import type { CellResult, Progress } from "@protocol";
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
  /** Whether the experiment runs on a cluster, which cannot run cells yet. */
  onCluster?: boolean;
}

/** The cells an experiment would run, how many, the most it could cost, and what each one came to. */
export default function ExperimentPlan({ studio, experimentId, cells, run, unsaved, onCluster }: ExperimentPlanProps) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);
  const [opened, setOpened] = useState<CellKey>();

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  return (
    <div className={styles.editor}>
      <PlanSummary plan={plan} />
      <CheckTasks studio={studio} experimentId={experimentId} />
      <PlannedCells plan={plan} cells={cells} run={run} locked={onCluster === true} onOpen={setOpened} />
      {opened && <OpenedCell studio={studio} experimentId={experimentId} cells={cells} cell={opened} />}
    </div>
  );
}

function OpenedCell({ studio, experimentId, cells, cell }: { studio: StudioConnection; experimentId: string; cells: ExperimentCells; cell: CellKey }) {
  const result = cells.results[cellKeyOf(cell)];

  if (!result) return null;

  return (
    <>
      <CellChecks checks={result.checks} />
      <CellDiff studio={studio} experimentId={experimentId} cell={cell} />
      <CellTranscript studio={studio} experimentId={experimentId} cell={cell} />
    </>
  );
}

function CellChecks({ checks }: { checks: CellResult["checks"] }) {
  if (!checks) return null;

  return (
    <ul>
      {checks.setup && <li>setup: {checks.setup.passed ? "passed" : "failed"} <pre>{checks.setup.tail}</pre></li>}
      {checks.checks.map((check) => (
        <li key={check.name}>{check.name}: {check.passed ? "passed" : "failed"} <pre>{check.tail}</pre></li>
      ))}
    </ul>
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

function PlannedCells({ plan, cells, run, locked, onOpen }: { plan: Plan; cells: ExperimentCells; run: ExperimentRun; locked: boolean; onOpen: (cell: CellKey) => void }) {
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const states = new Map((run.progress?.cells ?? []).map((cell) => [cellKeyOf(cell), cell]));
  const refusal = run.refusal ?? cells.refusal;

  return (
    <>
      <PermissionChoice value={permission} onChange={setPermission} />
      <RunControls run={run} permission={permission} total={plan.count} locked={locked} />
      {refusal && <p role="alert">{refusal}</p>}
      <table className={styles.cells}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th><th>Note</th><th></th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);
            const own = { locked, result: cells.results[key], running: cells.running.includes(key) };

            return <CellRow key={key} cell={cell} progress={states.get(key)} {...own} onOpen={() => onOpen(cell)} onRun={() => cells.run(cell, permission)} />;
          })}
        </tbody>
      </table>
    </>
  );
}

type CellProgress = Progress["cells"][number];

interface CellRowProps {
  cell: CellKey;
  progress: CellProgress | undefined;
  result: CellResult | undefined;
  /** Whether this cell was started on its own from its Run button. */
  running: boolean;
  locked: boolean;
  onOpen: () => void;
  onRun: () => void;
}

function CellRow({ cell, progress, result, running, locked, onOpen, onRun }: CellRowProps) {
  const state = stateOf(progress, { result, running });
  const text = textOf(progress, result, state);
  const finished = state === "done" || state === "error";

  return (
    <tr>
      <td>{cell.task}</td>
      <td>{cell.arm}</td>
      <td>{cell.replicate}</td>
      <td data-state={state}>{finished ? <button type="button" className={styles.state} title="Open the diff and the transcript" onClick={onOpen}>{text}</button> : text}</td>
      <td>{state === "waiting" ? "not run" : null}</td>
      <td>
        <button type="button" className={styles.quiet} disabled={locked || state !== "waiting"} onClick={onRun}>Run</button>
      </td>
    </tr>
  );
}

function stateOf(progress: CellProgress | undefined, own: { result: CellResult | undefined; running: boolean }): CellProgress["state"] {
  if (own.result) return own.result.state;
  if (own.running) return "running";

  return progress?.state ?? "waiting";
}

function textOf(progress: CellProgress | undefined, result: CellResult | undefined, state: CellProgress["state"]): string {
  const { outcome, reason } = result ?? progress ?? {};
  const ends: Partial<Record<CellProgress["state"], string>> = {
    done: outcome ? `done: ${outcome}` : "done",
    error: reason ? `error: ${reason}` : "error",
  };

  return ends[state] ?? state;
}
