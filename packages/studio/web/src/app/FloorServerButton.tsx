import { useEffect, useId, useRef, useState } from "react";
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
  const headingId = useId();

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  return (
    <dialog ref={dialogRef} aria-labelledby={headingId} className={styles.dialog} onCancel={onClose}>
      <h2 id={headingId}>Run your own stations</h2>
      <p>Stations you write in code take their work from this Studio's floor. Start one in a terminal; it restarts on save.</p>
      {typeof floorConnection === "object" ? <Connection connection={floorConnection} /> : <p role="alert">{floorConnection}</p>}
      <ServiceStations {...{ stations, now, workers }} />
      <button type="button" className={styles.close} onClick={onClose}>Close</button>
    </dialog>
  );
}

function ServiceStations({ stations, now, workers }: Pick<Props, "stations" | "now" | "workers">) {
  return (
    <section className={styles.step}>
      <h3>2 Your service stations</h3>
      {stations.length === 0 ? (
        <p>This line has no service stations. Agent and human stations need no worker.</p>
      ) : (
        <>
          <p>{stations.filter((name) => stationHasWorker(name, now, workers)).length} of {stations.length} have a worker running</p>
          <div className={styles.stationScroll}>
            <table className={styles.stations}>
              <tbody>
                {stations.map((name) => <StationRow key={name} {...{ name, now, workers }} />)}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function StationRow({ name, now, workers }: Pick<Props, "now" | "workers"> & { name: string }) {
  const seconds = secondsSinceClaim(`station:${name}`, now, workers);

  return (
    <tr>
      <th scope="row">{name}</th>
      <td>
        <span className={styles.status}>
          <span className={seconds === undefined ? shell.dot : `${shell.dot} ${shell.dotOpen}`} aria-hidden="true" />
          {seconds === undefined ? "waiting for your worker" : `running, last claim ${seconds} s ago`}
        </span>
      </td>
    </tr>
  );
}

function Connection({ connection }: { connection: FloorConnection }) {
  return (
    <section className={styles.step}>
      <h3>1 Start a station</h3>
      <CopyLine text={`node --env-file=${connection.envPath} --watch <your station>.js`} label="Copy the command" />
      <p>The address and token in floor.env stay the same for this folder.</p>
      <details>
        <summary>For other languages or curl</summary>
        <CopyLine text={`export FLOOR_API_URL=${connection.url}`} label="Copy export FLOOR_API_URL" />
        <CopyLine text={`export FLOOR_SERVICE_TOKEN=${connection.token}`} label="Copy export FLOOR_SERVICE_TOKEN" />
      </details>
    </section>
  );
}

function CopyLine({ text, label }: { text: string; label: string }) {
  return (
    <div className={styles.line}>
      <code className={styles.code}>{text}</code>
      <button type="button" className={styles.copy} aria-label={label} onClick={() => void navigator.clipboard.writeText(text)}>Copy</button>
    </div>
  );
}

function stationHasWorker(name: string, now: number, workers: WorkerClaims): boolean {
  return secondsSinceClaim(`station:${name}`, now, workers) !== undefined;
}
