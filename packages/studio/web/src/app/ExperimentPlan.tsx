import { useState } from "react";
import CellTranscript from "./CellTranscript";
import styles from "./screens.module.css";
import { cellKeyOf, stateOf, useExperimentCells, type CellKey, type Permission } from "./use-experiment-cells";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

/** The cells an experiment would run, how many, and the most it could cost. */
export default function ExperimentPlan({ studio, experimentId, unsaved }: { studio: StudioConnection; experimentId: string; unsaved?: boolean }) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);
  const cells = useExperimentCells(studio, experimentId);
  const [permission, setPermission] = useState<Permission>("acceptEdits");
  const [opened, setOpened] = useState<CellKey>();

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  const { waves, maxCostUsd, unpriced } = plan.estimate;

  return (
    <div>
      <p>{plan.count} cells</p>
      {unpriced.length > 0 && <p>No price for {unpriced.join(", ")}: their cost is not known</p>}
      <p>Estimate: {waves} waves, at most ${maxCostUsd.toFixed(2)}</p>
      <label>
        Permission
        <select value={permission} onChange={(event) => setPermission(event.target.value as Permission)}>
          <option value="acceptEdits">acceptEdits</option>
          <option value="bypass">bypass</option>
        </select>
      </label>
      {cells.refusal && <p role="alert">{cells.refusal}</p>}
      <table className={styles.bag}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th><th>State</th><th></th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => {
            const key = cellKeyOf(cell);
            const result = cells.results[key];
            const busy = cells.running.includes(key);

            return (
              <tr key={key} onClick={() => result && setOpened(cell)}>
                <td>{cell.task}</td>
                <td>{cell.arm}</td>
                <td>{cell.replicate}</td>
                <td>{stateOf(result, busy)}</td>
                <td><button type="button" disabled={busy || result !== undefined} onClick={() => cells.run(cell, permission)}>Run</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {opened && <CellTranscript studio={studio} experimentId={experimentId} cell={opened} />}
    </div>
  );
}
