import { useId, useState } from "react";
import { answerOfEventText, type EventCheck, curlOf, eventTextOf, exampleActionOf, exampleEventOf, floorAnswerOf, outputsOf } from "./event-json";
import type { Produced, ReportField, StandInAction } from "./stand-in-report";
import { useFloorConnection, type TestFloorControls } from "./use-floor-connection";
import type { Answer } from "./use-answer";
import type { TestRunControls } from "./use-test-run";
import { blobSourcesOf, useBlobHashes } from "./use-blob-hashes";
import JsonEditor from "./JsonEditor";
import styles from "./line.module.css";

type EventJsonControls = TestFloorControls & Pick<TestRunControls, "postToFloor" | "storeBlob">;

interface WorkerAnswerProps {
  controls: EventJsonControls | undefined;
  floorVisitId: string | undefined;
  actions: StandInAction[];
  answer: Answer;
  nodeId: string;
  stationId: string;
}

export default function WorkerAnswer({ controls, floorVisitId, actions, answer, nodeId, stationId }: WorkerAnswerProps) {
  const connection = useFloorConnection(controls);
  const headingId = useId();
  const floorUrl = typeof connection === "object" ? connection.url : undefined;

  return (
    <section className={styles.workerAnswer} aria-labelledby={headingId}>
      <h3 id={headingId}>As the worker sends it</h3>
      {floorVisitId === undefined ? <p>Waiting for the test floor to queue this visit.</p> : (
        <>
          <WorkerSteps floorUrl={floorUrl} floorVisitId={floorVisitId} />
          <EventJsonEditor controls={controls} floorUrl={floorUrl} floorVisitId={floorVisitId} actions={actions} answer={answer} check={{ nodeId, stationId, actions }} />
        </>
      )}
    </section>
  );
}

function WorkerSteps({ floorUrl, floorVisitId }: { floorUrl: string | undefined; floorVisitId: string }) {
  if (floorUrl === undefined) return null;

  return (
    <ol className={styles.workerSteps} aria-label="Worker steps">
      <li>GET <code>{floorUrl}/station-runs/{floorVisitId}/brief</code> to read the brief</li>
      <li>POST <code>{floorUrl}/blobs</code> to store each file output and put its hash in produced</li>
      <li>POST <code>{floorUrl}/events</code> with Authorization: Bearer $FLOOR_SERVICE_TOKEN</li>
    </ol>
  );
}

function EventJsonEditor({ controls, floorUrl, floorVisitId, actions, answer, check }: { controls: EventJsonControls | undefined; floorUrl: string | undefined; floorVisitId: string; actions: StandInAction[]; answer: Answer; check: EventCheck }) {
  const { text: example, refusals, fields } = useExampleText(controls, floorVisitId, actions, answer);
  const text = answer.eventText ?? example;
  const read = answerOfEventText(text, check);
  const statusRefusal = "refusal" in read ? read.refusal : refusals.at(0);
  const { send, refusal } = useSendToFloor(controls, fields, answer);

  return (
    <>
      <JsonEditor label="Event JSON" value={text} onChange={(edited) => answer.editEventText(edited, answerOfEventText(edited, check))} />
      {statusRefusal === undefined ? null : <p role="status">{statusRefusal}</p>}
      <EventJsonActions floorUrl={floorUrl} text={text} answer={answer} send={statusRefusal === undefined ? send : undefined} />
      {refusal === undefined ? null : <p role="alert">{refusal}</p>}
    </>
  );
}

function EventJsonActions({ floorUrl, text, answer, send }: { floorUrl: string | undefined; text: string; answer: Answer; send: ((eventText: string) => void) | undefined }) {
  const copyCurl = floorUrl === undefined ? undefined : () => void navigator.clipboard.writeText(curlOf(floorUrl, text));

  return (
    <div data-actions>
      <button type="button" data-quiet disabled={send === undefined} onClick={() => send?.(text)}>Send as the worker</button>
      <button type="button" data-quiet disabled={copyCurl === undefined} onClick={copyCurl}>Copy as curl</button>
      <button type="button" data-quiet onClick={() => answer.resetEventText()}>Reset to the fields</button>
    </div>
  );
}

function useSendToFloor(controls: EventJsonControls | undefined, fields: ReportField[], answer: Answer) {
  const [refusal, setRefusal] = useState<string>();
  if (controls === undefined) return { send: undefined, refusal };

  const { pasted } = blobSourcesOf(fields, answer.sides, answer.entered, answer.picked);
  const send = (eventText: string) => void storeThenPost(controls, pasted, eventText).then(setRefusal, (reason: Error) => setRefusal(reason.message));

  return { send, refusal };
}

async function storeThenPost(controls: EventJsonControls, pasted: Produced, eventText: string): Promise<string | undefined> {
  await Promise.all(Object.values(pasted).map((text) => controls.storeBlob({ text })));
  const floor = await controls.postToFloor(eventText);

  return floorAnswerOf(floor.status, floor.body);
}

function useExampleText(controls: EventJsonControls | undefined, floorVisitId: string, actions: StandInAction[], answer: Answer): { text: string; refusals: string[]; fields: ReportField[] } {
  const exampleAction = exampleActionOf(answer.chosen, actions);
  const fields = exampleAction ? outputsOf(exampleAction) : [];
  const { hashes, refusals } = useBlobHashes(fields, answer, controls?.storeBlob);

  return { text: exampleAction ? eventTextOf(exampleEventOf(floorVisitId, exampleAction, answer.entered, hashes)) : "", refusals, fields };
}
