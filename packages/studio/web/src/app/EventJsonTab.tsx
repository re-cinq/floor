import { useId, useState } from "react";
import { answerOfEventText, type EventCheck, type EventRead, curlOf, eventTextOf, exampleActionOf, exampleEventOf, floorAnswerOf } from "./event-json";
import type { FloorAnswer } from "@/socket/studio-connection";
import type { StandInAction } from "./stand-in-report";
import { useFloorConnection, type TestFloorControls } from "./use-floor-connection";
import type { Answer } from "./use-answer";
import styles from "./line.module.css";

interface EventJsonControls extends TestFloorControls {
  postToFloor: (text: string) => Promise<FloorAnswer>;
}

interface EventJsonTabProps {
  controls: EventJsonControls | undefined;
  floorVisitId: string | undefined;
  actions: StandInAction[];
  answer: Answer;
  nodeId: string;
  stationId: string;
}

export default function EventJsonTab({ controls, floorVisitId, actions, answer, nodeId, stationId }: EventJsonTabProps) {
  const connection = useFloorConnection(controls);
  const floorUrl = typeof connection === "object" ? connection.url : undefined;
  if (floorVisitId === undefined) return <p>Waiting for the test floor to queue this visit.</p>;

  return (
    <>
      <WorkerSteps floorUrl={floorUrl} floorVisitId={floorVisitId} />
      <EventJsonEditor controls={controls} floorUrl={floorUrl} floorVisitId={floorVisitId} actions={actions} answer={answer} check={{ nodeId, stationId, actions }} />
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

function EventJsonEditor({ controls, floorUrl, floorVisitId, actions, answer, check }: { controls: EventJsonControls | undefined; floorUrl: string | undefined; floorVisitId: string; actions: StandInAction[]; answer: Answer; check: EventCheck }) {
  const { chosen, entered } = answer;
  const exampleAction = exampleActionOf(chosen, actions);
  const example = exampleAction ? eventTextOf(exampleEventOf(floorVisitId, exampleAction, entered)) : "";
  const [text, setText] = useState(example);
  const read = answerOfEventText(text, check);
  const [refusal, setRefusal] = useState<string>();

  const editText = (edited: string) => {
    setText(edited);
    applyEventText(answerOfEventText(edited, check), answer);
  };

  const send = () => void controls?.postToFloor(text).then((floor) => setRefusal(floorAnswerOf(floor.status, floor.body)), (reason: Error) => setRefusal(reason.message));

  const copyCurl = floorUrl === undefined ? undefined : () => void navigator.clipboard.writeText(curlOf(floorUrl, text));

  return (
    <>
      <label>
        Event JSON
        <textarea className={styles.eventJson} spellCheck={false} rows={text.split("\n").length} value={text} onChange={(event) => editText(event.target.value)} />
      </label>
      {"refusal" in read ? <p role="status">{read.refusal}</p> : null}
      <div data-actions>
        <button type="button" disabled={"refusal" in read} onClick={send}>Send as the worker</button>
        <button type="button" data-quiet disabled={copyCurl === undefined} onClick={copyCurl}>Copy as curl</button>
        <button type="button" data-quiet onClick={() => setText(example)}>Reset to the example</button>
      </div>
      {refusal === undefined ? null : <p role="alert">{refusal}</p>}
    </>
  );
}

function applyEventText(read: EventRead, answer: Answer) {
  if ("refusal" in read) return;

  answer.choose(read.outcome);
  answer.setEntered({ ...answer.entered, ...read.produced });
}
