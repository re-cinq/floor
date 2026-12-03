import { useId, useState } from "react";
import { eventTextOf, exampleEventOf, type ReportAction } from "./event-json";
import type { StandInAction } from "./stand-in-report";
import { useFloorConnection, type TestFloorControls } from "./use-floor-connection";
import styles from "./line.module.css";

interface EventJsonTabProps {
  controls: TestFloorControls | undefined;
  floorVisitId: string | undefined;
  actions: StandInAction[];
}

export default function EventJsonTab({ controls, floorVisitId, actions }: EventJsonTabProps) {
  if (floorVisitId === undefined) return <p>Waiting for the test floor to queue this visit.</p>;

  return (
    <>
      <WorkerSteps controls={controls} floorVisitId={floorVisitId} />
      <EventJsonEditor floorVisitId={floorVisitId} firstAction={actions.find((action): action is ReportAction => action.kind === "report")} />
    </>
  );
}

function WorkerSteps({ controls, floorVisitId }: { controls: TestFloorControls | undefined; floorVisitId: string }) {
  const headingId = useId();
  const connection = useFloorConnection(controls);
  if (typeof connection !== "object") return null;

  return (
    <>
      <small id={headingId}>Worker steps</small>
      <ol aria-labelledby={headingId}>
        <li>GET <code>{connection.url}/station-runs/{floorVisitId}/brief</code> to read the brief</li>
        <li>POST <code>{connection.url}/blobs</code> to store each file output and put its hash in produced</li>
        <li>POST <code>{connection.url}/events</code> with Authorization: Bearer $FLOOR_SERVICE_TOKEN</li>
      </ol>
    </>
  );
}

function EventJsonEditor({ floorVisitId, firstAction }: { floorVisitId: string; firstAction: ReportAction | undefined }) {
  const [text, setText] = useState(firstAction ? eventTextOf(exampleEventOf(floorVisitId, firstAction)) : "");

  return (
    <label>
      Event JSON
      <textarea className={styles.eventJson} spellCheck={false} rows={text.split("\n").length} value={text} onChange={(event) => setText(event.target.value)} />
    </label>
  );
}
