import { useEffect, useRef, useState } from "react";
import type { FloorConnection, WorkerClaims } from "@/socket/studio-connection";
import { secondsSinceClaim } from "./WhoAnswersTable";
import shell from "./shell.module.css";
import styles from "./floor-server.module.css";

interface Props {
  floorConnection: FloorConnection | string | undefined;
  workers: WorkerClaims;
  now: number;
  stations: string[];
}

export default function FloorServerButton({ floorConnection, workers, now, stations }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const hasWorker = workers.some(({ tag }) => secondsSinceClaim(tag, now, workers) !== undefined);
  const label = hasWorker ? "floor server, a worker is connected" : "floor server, no worker connected";

  return (
    <>
      <button type="button" aria-label={label} onClick={() => setIsOpen(true)}>
        <span className={`${shell.dot} ${hasWorker ? shell.dotOpen : shell.dotClosed}`} aria-hidden="true" />
        floor server
      </button>
      {isOpen && <ServerDialog {...{ floorConnection, workers, now, stations }} onClose={() => setIsOpen(false)} />}
    </>
  );
}

function ServerDialog({ floorConnection, workers, now, stations, onClose }: Props & { onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} aria-label="Floor server" className={styles.dialog} onCancel={onClose}>
      {typeof floorConnection === "object" ? <Connection connection={floorConnection} /> : <p role="alert">{floorConnection}</p>}
      <ul className={styles.stations}>
        {stations.map((name) => <li key={name}>{stationText(name, now, workers)}</li>)}
      </ul>
      <button type="button" className={styles.close} onClick={onClose}>Close</button>
    </dialog>
  );
}

function Connection({ connection }: { connection: FloorConnection }) {
  return (
    <>
      <p className={styles.code}>{connection.url}</p>
      <ExportLine text={`export FLOOR_API_URL=${connection.url}`} name="export FLOOR_API_URL" />
      <ExportLine text={`export FLOOR_SERVICE_TOKEN=${connection.token}`} name="export FLOOR_SERVICE_TOKEN" />
      <p className={styles.code}>{`node --env-file=${connection.envPath} --watch <your station>.js`}</p>
    </>
  );
}

function ExportLine({ text, name }: { text: string; name: string }) {
  return (
    <div className={styles.line}>
      <code className={styles.code}>{text}</code>
      <button type="button" className={styles.copy} aria-label={`Copy ${name}`} onClick={() => void navigator.clipboard.writeText(text)}>Copy</button>
    </div>
  );
}

function stationText(name: string, now: number, workers: WorkerClaims): string {
  const seconds = secondsSinceClaim(`station:${name}`, now, workers);

  return seconds === undefined ? `station:${name}: no worker yet` : `station:${name}: connected, last claim ${seconds}s ago`;
}
