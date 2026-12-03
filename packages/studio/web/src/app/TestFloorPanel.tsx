import { useId } from "react";
import { useFloorConnection, type TestFloorControls } from "./use-floor-connection";
import { serviceStationsOf } from "./service-stations-of";
import type { LineView } from "@protocol";
import type { FloorConnection } from "@/socket/studio-connection";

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
  const connection = useFloorConnection(controls);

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
