import { useState } from "react";
import styles from "./experiment.module.css";
import type { StudioConnection } from "@/socket/studio-connection";

type Checked = Awaited<ReturnType<StudioConnection["checkExperimentTasks"]>>;

interface Check {
  isRunning?: boolean;
  tasks?: Checked;
  refusal?: string;
}

/** A quiet button that asks which tasks have acceptance tests that already pass at the start, and warns of each; Plan and Run still work. */
export default function CheckTasks({ studio, experimentId }: { studio: StudioConnection; experimentId: string }) {
  const [{ isRunning = false, tasks, refusal }, setCheck] = useState<Check>({});

  const check = () => {
    setCheck({ isRunning: true });

    studio.checkExperimentTasks(experimentId).then(
      (checked) => setCheck({ tasks: checked }),
      (error: Error) => setCheck({ refusal: error.message }),
    );
  };

  return (
    <>
      <button type="button" className={styles.quiet} disabled={isRunning} onClick={check}>{isRunning ? "Checking tasks" : "Check tasks"}</button>
      {refusal && <p role="alert">{refusal}</p>}
      {tasks && linesOf(tasks).map((line) => <p key={line}>{line}</p>)}
    </>
  );
}

function linesOf(tasks: Checked): string[] {
  if (tasks.length === 0) return ["No task has acceptance tests"];
  const invalid = tasks.filter(({ red }) => !red);

  return invalid.length === 0 ? ["Every task's acceptance tests fail at the start, as they must"] : invalid.map(({ task }) => `task ${task} is not valid: its acceptance tests already pass at the start`);
}
