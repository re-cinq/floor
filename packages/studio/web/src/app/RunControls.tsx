import type { Permission } from "./PermissionChoice";
import styles from "./experiment.module.css";
import type { ExperimentRun } from "./use-experiment-run";

interface RunControlsProps {
  run: ExperimentRun;
  permission: Permission;
  total: number;
  locked?: boolean;
}

/** The count done, what was spent, the one primary button and the quiet one that reruns errors. */
export default function RunControls({ run, permission, total, locked }: RunControlsProps) {
  const tally = tallyOf(run);

  return (
    <>
      <p>{tally.done} of {total} done, {tally.spent.toFixed(2)} USD spent</p>
      <button type="button" disabled={locked} onClick={() => (tally.running ? run.cancel() : run.start(permission))}>{primaryLabel(tally)}</button>
      {tally.errors > 0 && !tally.running && <button type="button" className={styles.quiet} onClick={() => run.rerunErrors(permission)}>Rerun errors</button>}
    </>
  );
}

interface Tally {
  done: number;
  errors: number;
  spent: number;
  running: boolean;
  older: boolean;
}

function tallyOf({ progress, older }: ExperimentRun): Tally {
  const states = (progress?.cells ?? []).map((cell) => cell.state);

  return {
    done: states.filter((state) => state === "done").length,
    errors: states.filter((state) => state === "error").length,
    spent: progress?.spent_usd ?? 0,
    running: progress?.state === "running",
    older,
  };
}

function primaryLabel({ running, done, errors, older }: Tally): string {
  if (running) return "Cancel";
  if (done + errors > 0) return "Resume";

  return older ? "Run on current version" : "Start";
}
