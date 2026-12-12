import { useState } from "react";
import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import ExperimentEditor from "./ExperimentEditor";
import NewExperiment from "./NewExperiment";
import { useExperiments } from "./use-experiments";
import styles from "./shell.module.css";

/** The experiments stored under `<pack>/experiments/<id>/`, by id. */
export default function ExperimentList({ studio, collection }: { studio: StudioConnection; collection: CollectionView }) {
  const { experiments, reload } = useExperiments(studio, collection);
  const [opened, setOpened] = useState<string | null>(null);

  return (
    <nav aria-label="Experiments" className={styles.section}>
      <h2 className={styles.sectionTitle}>experiments</h2>
      <ul className={styles.list}>
        {experiments.map((experiment) => (
          <li key={experiment.id}>
            <button type="button" onClick={() => setOpened(experiment.id)}>{experiment.id}</button>
          </li>
        ))}
      </ul>
      {opened && <ExperimentEditor key={`edit-${opened}`} studio={studio} collection={collection} experimentId={opened} />}
      {opened && <NewExperiment key={opened} studio={studio} collection={collection} onCreated={reload} copyOf={opened} />}
      <NewExperiment studio={studio} collection={collection} onCreated={reload} />
    </nav>
  );
}
