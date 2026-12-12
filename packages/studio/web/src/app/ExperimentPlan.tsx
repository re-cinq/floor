import { useEffect, useState } from "react";
import type { StudioConnection } from "@/socket/studio-connection";

type Plan = Awaited<ReturnType<StudioConnection["planExperiment"]>>;

/** The cells an experiment would run, how many, and the most it could cost; asked for when shown. */
export default function ExperimentPlan({ studio, experimentId }: { studio: StudioConnection; experimentId: string }) {
  const [plan, setPlan] = useState<Plan>();
  const [refusal, setRefusal] = useState<string>();

  useEffect(() => {
    studio.planExperiment(experimentId).then(setPlan, (error: Error) => setRefusal(error.message));
  }, [studio, experimentId]);

  if (refusal) return <p role="alert">{refusal}</p>;
  if (!plan) return null;

  const { waves, maxCostUsd } = plan.estimate;

  return (
    <div>
      <p>{plan.count} cells</p>
      <p>Estimate: {waves} waves, at most ${maxCostUsd.toFixed(2)}</p>
      <table>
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
