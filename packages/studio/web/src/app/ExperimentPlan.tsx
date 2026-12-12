import { useState } from "react";
import CellTranscript from "./CellTranscript";
import styles from "./screens.module.css";
import { cellKeyOf, stateOf, useExperimentCells, type CellKey, type Permission } from "./use-experiment-cells";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

type Plan = NonNullable<ReturnType<typeof useExperimentPlan>["plan"]>;

/** The cells an experiment would run, how many, and the most it could cost. */
export default function ExperimentPlan({ studio, experimentId, unsaved }: { studio: StudioConnection; experimentId: string; unsaved?: boolean }) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  return <PlannedCells studio={studio} experimentId={experimentId} plan={plan} />;
}

function PlannedCells({ studio, experimentId, plan }: { studio: StudioConnection; experimentId: string; plan: Plan }) {
  const cells = useExperimentCells(studio, experimentId);
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const [opened, setOpened] = useState<CellKey>();
  const { waves, maxCostUsd, unpriced } = plan.estimate;

  return (
    <div>
      <p>{plan.count} cells</p>
      {unpriced.length > 0 && <p>No price for {unpriced.join(", ")}: their cost is not known</p>}
      <p>Estimate: {waves} waves, at most ${maxCostUsd.toFixed(2)}</p>
      <PermissionChoice value={permission} onChange={setPermission} />
      {cells.refusal && <p role="alert">{cells.refusal}</p>}
      <table className={styles.bag}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th><th></th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);
            const status = cells.running.includes(key) ? "running" : "idle";

            return <CellRow key={key} cell={cell} result={cells.results[key]} status={status} onOpen={() => setOpened(cell)} onRun={() => cells.run(cell, permission)} />;
          })}
        </tbody>
      </table>
      {opened && <CellTranscript studio={studio} experimentId={experimentId} cell={opened} />}
    </div>
  );
}

function PermissionChoice({ value, onChange }: { value: Permission; onChange: (permission: Permission) => void }) {
  return (
    <label>
      Permission
      <select value={value} onChange={(event) => onChange(event.target.value as Permission)}>
        <option value="acceptEdits">acceptEdits</option>
        <option value="bypass">bypass</option>
      </select>
    </label>
  );
}

interface CellRowProps {
  cell: CellKey;
  result: Parameters<typeof stateOf>[0];
  status: Parameters<typeof stateOf>[1];
  onOpen: () => void;
  onRun: () => void;
}

function CellRow({ cell, result, status, onOpen, onRun }: CellRowProps) {
  return (
    <tr onClick={() => result && onOpen()}>
      <td>{cell.task}</td>
      <td>{cell.arm}</td>
      <td>{cell.replicate}</td>
      <td>{stateOf(result, status)}</td>
      <td><button type="button" disabled={status === "running" || result !== undefined} onClick={onRun}>Run</button></td>
    </tr>
  );
}
