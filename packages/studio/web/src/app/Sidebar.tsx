import type { CollectionView } from "@protocol";
import type { SchemePref } from "@/theme/scheme";
import type { ConnectionState, StudioConnection } from "@/socket/studio-connection";
import ConnectionIndicator from "./ConnectionIndicator";
import FloorServer from "./FloorServer";
import LineList from "./LineList";
import EnvironmentList from "./EnvironmentList";
import RefusedFiles from "./RefusedFiles";
import ThemeSwitch from "./ThemeSwitch";
import styles from "./shell.module.css";

export interface SidebarProps {
  collection: CollectionView | null;
  connection: ConnectionState;
  selectedLineId: string | undefined;
  hrefOf: (lineId: string) => string;
  inProgress: Record<string, number>;
  scheme: { pref: SchemePref; onChoose: (pref: SchemePref) => void };
  studio?: StudioConnection;
}

export default function Sidebar({ collection, connection, selectedLineId, hrefOf, inProgress, scheme, studio }: SidebarProps) {
  return (
    <aside className={styles.sidebar} aria-label="Collection">
      <div className={styles.brand}>
        <span className={styles.brandName}>floor studio</span>
        <span className={styles.brandKind}>by re:cinq</span>
      </div>
      {collection && (
        <>
          {collection.folder && <p className={styles.folder}>{collection.folder}</p>}
          <LineList lines={collection.lines} selectedLineId={selectedLineId} hrefOf={hrefOf} inProgress={inProgress} />
          <EnvironmentList entries={collection.environment ?? []} />
          <RefusedFiles files={collection.refused} />
        </>
      )}
      <div className={styles.footer}>
        <ThemeSwitch pref={scheme.pref} onChoose={scheme.onChoose} />
        <ConnectionIndicator state={connection} />
        {studio && collection && <FloorServer studio={studio} collection={collection} />}
      </div>
    </aside>
  );
}
