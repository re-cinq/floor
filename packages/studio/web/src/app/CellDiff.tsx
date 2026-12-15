import { useEffect, useState } from "react";
import styles from "./experiment.module.css";
import type { CellKey } from "./use-experiment-cells";
import type { StudioConnection } from "@/socket/studio-connection";

/** The change the agent left in one finished cell, as the patch text. */
export default function CellDiff({ studio, experimentId, cell }: { studio: StudioConnection; experimentId: string; cell: CellKey }) {
  const [patch, setPatch] = useState<string>();
  const { task, arm, replicate } = cell;

  useEffect(() => {
    setPatch(undefined);
    let current = true;

    void studio.experimentDiff(experimentId, { task, arm, replicate }).then((read) => current && setPatch(read.patch), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, task, arm, replicate]);

  return patch === undefined ? null : (
    <section aria-label="Diff" className={styles.wide}>
      <h3>Diff</h3>
      <pre className={styles.patch}>{patch || "No changes"}</pre>
    </section>
  );
}
