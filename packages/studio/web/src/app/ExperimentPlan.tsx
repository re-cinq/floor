import styles from "./screens.module.css";
import { useExperimentPlan } from "./use-experiment-plan";
import type { StudioConnection } from "@/socket/studio-connection";

/** The cells an experiment would run, how many, and the most it could cost. */
export default function ExperimentPlan({ studio, experimentId, unsaved }: { studio: StudioConnection; experimentId: string; unsaved?: boolean }) {
  const { plan, refusal } = useExperimentPlan(studio, experimentId);

  if (unsaved) return <p>Save to plan your latest edits</p>;
  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  const { waves, maxCostUsd, unpriced } = plan.estimate;

  return (
    <div>
      <p>{plan.count} cells</p>
      {unpriced.length > 0 && <p>No price for {unpriced.join(", ")}: their cost is not known</p>}
      <p>Estimate: {waves} waves, at most ${maxCostUsd.toFixed(2)}</p>
      <table className={styles.bag}>
        <thead><tr><th>Task</th><th>Model</th><th>Replicate</th></tr></thead>
        <tbody>
          {plan.cells.map((cell) => (
            <tr key={`${cell.task}-${cell.arm}-${cell.replicate}`}><td>{cell.task}</td><td>{cell.arm}</td><td>{cell.replicate}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
