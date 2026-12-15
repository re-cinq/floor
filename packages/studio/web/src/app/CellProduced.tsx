import { useEffect, useState } from "react";
import type { CellProducedFile } from "@protocol";
import styles from "./experiment.module.css";
import type { CellKey } from "./use-experiment-cells";
import type { StudioConnection } from "@/socket/studio-connection";

/** The files the station of one finished cell declares it produces, as the agent left them. */
export default function CellProduced({ studio, experimentId, cell }: { studio: StudioConnection; experimentId: string; cell: CellKey }) {
  const [produced, setProduced] = useState<CellProducedFile[]>();
  const { task, arm, replicate } = cell;

  useEffect(() => {
    setProduced(undefined);
    let current = true;

    void studio.experimentProduced(experimentId, { task, arm, replicate }).then((read) => current && setProduced(read.produced), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, task, arm, replicate]);

  if (!produced || produced.length === 0) return null;

  return (
    <section aria-label="Produced">
      <h3>Produced</h3>
      {produced.map((file) => <ProducedFile key={file.path} file={file} />)}
    </section>
  );
}

function ProducedFile({ file }: { file: CellProducedFile }) {
  if (!file.found) return <p>{file.path}: not written</p>;
  if (file.text === undefined) return <p>{file.path} ({file.size} bytes)</p>;

  return (
    <>
      <h4>{file.path}</h4>
      <pre className={styles.patch}>{file.text}</pre>
    </>
  );
}
