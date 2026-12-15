import { useEffect, useState } from "react";
import type { CellProducedFile } from "@protocol";
import styles from "./experiment.module.css";
import type { CellKey } from "./use-experiment-cells";
import type { StudioConnection } from "@/socket/studio-connection";

/** The files the station of one finished cell produced: a text file's contents, any other file's size. */
export default function CellProduced({ studio, experimentId, cell }: { studio: StudioConnection; experimentId: string; cell: CellKey }) {
  const [files, setFiles] = useState<CellProducedFile[]>([]);
  const { task, arm, replicate } = cell;

  useEffect(() => {
    setFiles([]);
    let current = true;

    void studio.experimentProduced(experimentId, { task, arm, replicate }).then((read) => current && setFiles(read.files), () => undefined);

    return () => {
      current = false;
    };
  }, [studio, experimentId, task, arm, replicate]);

  if (files.length === 0) return null;

  return (
    <section aria-label="Produced" className={styles.wide}>
      <h3>Produced</h3>
      {files.map((file) => <ProducedFile key={file.path} file={file} />)}
    </section>
  );
}

function ProducedFile({ file: { path, found, size, text } }: { file: CellProducedFile }) {
  if (text === undefined) return <p>{path}: {found ? `${size} bytes` : "not written"}</p>;

  return (
    <figure>
      <figcaption>{path}</figcaption>
      <pre className={styles.document}>{text}</pre>
    </figure>
  );
}
