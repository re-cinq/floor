import type { CollectionView } from "@protocol";
import { withExactSelection } from "@/socket/fragment";
import type { StudioConnection } from "@/socket/studio-connection";
import NewExperiment from "./NewExperiment";
import type { Experiments } from "./use-experiments";
import styles from "./shell.module.css";

/** The experiments stored under `<pack>/experiments/<id>/`, by id. */
export default function ExperimentList({ studio, collection, listed, selectedId }: { studio: StudioConnection; collection: CollectionView; listed: Experiments; selectedId: string | undefined }) {
  return (
    <nav aria-label="Experiments" className={styles.section}>
      <h2 className={styles.sectionTitle}>experiments</h2>
      <ul className={styles.list}>
        {listed.experiments.map((experiment) => (
          <li key={experiment.id}>
            <a className={styles.lineLink} href={withExactSelection(window.location.hash, { experiment: experiment.id })} aria-current={experiment.id === selectedId ? "page" : undefined}>{experiment.id}</a>
          </li>
        ))}
      </ul>
      <NewExperiment studio={studio} collection={collection} onCreated={listed.reload} />
    </nav>
  );
}
