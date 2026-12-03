import { useId, useState } from "react";
import { useAskOnReopen } from "./use-ask-on-reopen";
import { serviceStationsOf } from "./service-stations-of";
import type { LineView } from "@protocol";
import type { FloorConnection } from "@/socket/studio-connection";

/** What the panel needs of a live connection. */
export interface TestFloorControls {
  floorConnection: () => Promise<FloorConnection>;
  reopened: (listener: () => void) => () => void;
}

interface Props {
  line: LineView;
  controls: TestFloorControls | undefined;
}

export default function TestFloorPanel({ line, controls }: Props) {
  const stations = serviceStationsOf(line);

  return stations.length > 0 ? <ServiceFloorPanel stations={stations} controls={controls} /> : null;
}

function ServiceFloorPanel({ stations, controls }: { stations: string[]; controls: TestFloorControls | undefined }) {
  const headingId = useId();
  const [connection, setConnection] = useState<FloorConnection | string>();

  const ask = () => void controls?.floorConnection().then(setConnection, (reason: Error) => setConnection(reason.message));

  useAskOnReopen(controls?.reopened, ask, [controls]);

  return connection && (
    <section aria-labelledby={headingId}>
      <h2 id={headingId}>Test floor</h2>
      <ul>{stations.map((station) => <li key={station}>station:{station}</li>)}</ul>
      {typeof connection === "string" ? <p role="alert">{connection}</p> : <FloorExports connection={connection} />}
    </section>
  );
}

function FloorExports({ connection }: { connection: FloorConnection }) {
  return (
    <>
      <code>export FLOOR_API_URL={connection.url}</code>
      <code>export FLOOR_SERVICE_TOKEN={connection.token}</code>
    </>
  );
}
