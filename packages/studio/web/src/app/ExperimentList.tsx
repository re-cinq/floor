import type { CollectionView } from "@protocol";
import type { StudioConnection } from "@/socket/studio-connection";
import { useExperiments } from "./use-experiments";
import styles from "./shell.module.css";

/** The experiments stored under `<pack>/experiments/<id>/`, by id. */
export default function ExperimentList({ studio, collection }: { studio: StudioConnection; collection: CollectionView }) {
  const experiments = useExperiments(studio, collection);

  return (
    <nav aria-label="Experiments" className={styles.section}>
      <h2 className={styles.sectionTitle}>experiments</h2>
      <ul className={styles.list}>
        {experiments.map((experiment) => (
          <li key={experiment.id}>{experiment.id}</li>
        ))}
      </ul>
    </nav>
  );
}
