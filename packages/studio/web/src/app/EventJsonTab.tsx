import { useId, useState } from "react";
import { curlOf, eventTextOf, exampleEventOf, floorAnswerOf, jsonErrorOf, type ReportAction } from "./event-json";
import type { FloorAnswer } from "@/socket/studio-connection";
import type { StandInAction } from "./stand-in-report";
import { useFloorConnection, type TestFloorControls } from "./use-floor-connection";
import styles from "./line.module.css";

interface EventJsonControls extends TestFloorControls {
  postToFloor: (text: string) => Promise<FloorAnswer>;
}

interface EventJsonTabProps {
  controls: EventJsonControls | undefined;
  floorVisitId: string | undefined;
  actions: StandInAction[];
}

export default function EventJsonTab({ controls, floorVisitId, actions }: EventJsonTabProps) {
  const connection = useFloorConnection(controls);
  const floorUrl = typeof connection === "object" ? connection.url : undefined;
  if (floorVisitId === undefined) return <p>Waiting for the test floor to queue this visit.</p>;

  return (
    <>
      <WorkerSteps floorUrl={floorUrl} floorVisitId={floorVisitId} />
      <EventJsonEditor controls={controls} floorUrl={floorUrl} floorVisitId={floorVisitId} firstAction={actions.find((action): action is ReportAction => action.kind === "report")} />
    </>
  );
}

function WorkerSteps({ floorUrl, floorVisitId }: { floorUrl: string | undefined; floorVisitId: string }) {
  const headingId = useId();
  if (floorUrl === undefined) return null;

  return (
    <>
      <small id={headingId}>Worker steps</small>
      <ol className={styles.workerSteps} aria-labelledby={headingId}>
        <li>GET <code>{floorUrl}/station-runs/{floorVisitId}/brief</code> to read the brief</li>
        <li>POST <code>{floorUrl}/blobs</code> to store each file output and put its hash in produced</li>
        <li>POST <code>{floorUrl}/events</code> with Authorization: Bearer $FLOOR_SERVICE_TOKEN</li>
      </ol>
    </>
  );
}

function EventJsonEditor({ controls, floorUrl, floorVisitId, firstAction }: { controls: EventJsonControls | undefined; floorUrl: string | undefined; floorVisitId: string; firstAction: ReportAction | undefined }) {
  const example = firstAction ? eventTextOf(exampleEventOf(floorVisitId, firstAction)) : "";
  const [text, setText] = useState(example);
  const jsonError = jsonErrorOf(text);
  const [refusal, setRefusal] = useState<string>();

  const send = () => void controls?.postToFloor(text).then((answer) => setRefusal(floorAnswerOf(answer.status, answer.body)), (reason: Error) => setRefusal(reason.message));

  const copyCurl = floorUrl === undefined ? undefined : () => void navigator.clipboard.writeText(curlOf(floorUrl, text));

  return (
    <>
      <label>
        Event JSON
        <textarea className={styles.eventJson} spellCheck={false} rows={text.split("\n").length} value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      {jsonError === undefined ? null : <p role="status">Not JSON: {jsonError}</p>}
      <div data-actions>
        <button type="button" disabled={jsonError !== undefined} onClick={send}>Send as the worker</button>
        <button type="button" data-quiet disabled={copyCurl === undefined} onClick={copyCurl}>Copy as curl</button>
        <button type="button" data-quiet onClick={() => setText(example)}>Reset to the example</button>
      </div>
      {refusal === undefined ? null : <p role="alert">{refusal}</p>}
    </>
  );
}
