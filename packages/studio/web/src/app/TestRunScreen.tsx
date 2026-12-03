import { useMemo } from "react";
import { createPortal } from "react-dom";
import styles from "./screens.module.css";
import type { LineView } from "@protocol";
import type { ListFolder } from "./PathPicker";
import WaitingVisit from "./WaitingVisit";
import type { TestReadResult } from "@/socket/studio-connection";
import type { ReportVisit, SendEvent, StandInAnswer } from "./stand-in-report";
import { useTestRun, type TestRunControls } from "./use-test-run";
import TestFloorPanel from "./TestFloorPanel";
import { FolderIcon } from "./icons";
import VisitInspector, { type Answering } from "./VisitInspector";
import { useCloseOnEscape } from "./use-close-on-escape";
import { useSelectWaitingVisit } from "./use-select-waiting-visit";
import VisitTable from "./VisitTable";
import { statusTone } from "./run-status-tone";
import { isInProgress } from "./in-progress-counts";
import { overlayOf, waitingOf, waitingVisitsOf } from "./run-overlay";
import { latestVisitOf, visitOf } from "./test-visit-wording";
import { graphOf } from "@/graph/graph-of";
import { RunGraphView } from "@re-cinq/floor-graph";

interface TestRunScreenProps {
  line: LineView;
  run: string;
  controls: TestRunControls | undefined;
  barActions: HTMLElement | null;
  selectedVisit: string | undefined;
  onSelectVisit: (visit: string | undefined) => void;
}

export default function TestRunScreen({ line, run, controls, barActions, selectedVisit, onSelectVisit }: TestRunScreenProps) {
  const closeVisit = () => onSelectVisit(undefined);
  useCloseOnEscape(closeVisit);
  const { state, refusal, report, sendEvent, cancel, openRunFolder, openVisitFolder } = useTestRun(controls, run);
  useSelectWaitingVisit(state, selectedVisit, onSelectVisit);

  return (
    <div className={`${styles.screen} ${styles.testRun}`}>
      <RunTitle lineId={line.id} state={state} cancel={cancel} />
      <RunGraph line={line} state={state} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />
      {isInProgress(state?.status) && <TestFloorPanel line={line} controls={controls} />}
      <OpenRunFolder slot={barActions} visible={Boolean(state)} onOpen={openRunFolder} />
      <RunDetails state={state} openVisitFolder={openVisitFolder} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />
      <SelectedVisitInspector line={line} run={run} state={state} selectedVisit={selectedVisit} controls={controls} report={report} sendEvent={sendEvent} onSelectVisit={onSelectVisit} onClose={closeVisit} />
      <WaitingForYou line={line} state={state} report={report} sendEvent={sendEvent} listFolder={controls?.listFolder} />
      {refusal && <p role="alert">{refusal}</p>}
    </div>
  );
}

interface RunGraphProps {
  line: LineView;
  state: TestReadResult | undefined;
  selectedVisit: string | undefined;
  onSelectVisit: (visit: string) => void;
}

function RunGraph({ line, state, selectedVisit, onSelectVisit }: RunGraphProps) {
  const definition = useMemo(() => graphOf(line), [line]);
  const visits = useMemo(() => state?.visits ?? [], [state]);
  const overlay = useMemo(() => overlayOf(visits, state?.status), [visits, state]);
  const waiting = useMemo(() => waitingOf(state), [state]);

  const selectLatestVisit = (nodeId: string) => {
    const latest = latestVisitOf(visits, nodeId);
    if (latest) onSelectVisit(latest.id);
  };

  return (
    <div className={styles.runGraph}>
      <RunGraphView definition={definition} run={overlay} waiting={waiting} show="all" selectedNodeId={visitOf(state, selectedVisit)?.nodeId} onSelectNode={selectLatestVisit} />
    </div>
  );
}

interface SelectedVisitInspectorProps {
  line: LineView;
  run: string;
  state: TestReadResult | undefined;
  selectedVisit: string | undefined;
  controls: TestRunControls | undefined;
  report: ReportVisit;
  sendEvent: SendEvent;
  onSelectVisit: (visit: string) => void;
  onClose: () => void;
}

function SelectedVisitInspector({ line, run, state, selectedVisit, controls, report, sendEvent, onSelectVisit, onClose }: SelectedVisitInspectorProps) {
  const visit = visitOf(state, selectedVisit);
  const station = line.nodes.find((node) => node.id === visit?.nodeId);

  return <VisitInspector run={run} folder={state?.folder} visit={visit} station={station} controls={controls} visits={state?.visits ?? []} onSelectVisit={onSelectVisit} onClose={onClose} answering={answeringOf(state, visit, { report, sendEvent, listFolder: controls?.listFolder })} />;
}

interface AnsweringTools {
  report: ReportVisit;
  sendEvent: SendEvent;
  listFolder: ListFolder | undefined;
}

function answeringOf(state: TestReadResult | undefined, visit: TestReadResult["visits"][number] | undefined, { report, sendEvent, listFolder }: AnsweringTools): Answering | undefined {
  const actions = visit && offeredTo(state, visit.id);
  if (!visit || !actions?.length) return undefined;

  return { actions, report: (answer: StandInAnswer) => report(visit.id, answer), sendEvent, listFolder };
}

function RunTitle({ lineId, state, cancel }: { lineId: string; state: TestReadResult | undefined; cancel: () => void }) {
  const status = runStatus(state);

  return (
    <header className={styles.runTitle}>
      <h1>{lineId} test run</h1>
      {state && status && <span role="status" className={styles.statusPill} data-tone={statusTone(state)}>{status}</span>}
      {isInProgress(state?.status) && <button onClick={cancel}>Cancel</button>}
    </header>
  );
}

function OpenRunFolder({ slot, visible, onOpen }: { slot: HTMLElement | null; visible: boolean; onOpen: () => void }) {
  if (!slot || !visible) return null;

  return createPortal(<button className={styles.openRunFolder} onClick={onOpen}><FolderIcon />Open run folder</button>, slot);
}

function RunDetails({ state, openVisitFolder, selectedVisit, onSelectVisit }: { state: TestReadResult | undefined; openVisitFolder: (visit: string) => void; selectedVisit: string | undefined; onSelectVisit: (visit: string) => void }) {
  return (
    <>
      <VisitTable visits={state?.visits ?? []} runStatus={state?.status} openVisitFolder={openVisitFolder} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />
      <RunBag bag={state?.bag} />
    </>
  );
}

function RunBag({ bag }: { bag: TestReadResult["bag"] }) {
  if (!bag) return null;

  return (
    <table aria-label="Bag" className={styles.bag}>
      <thead>
        <tr>
          <th>name</th>
          <th>kind</th>
          <th>value</th>
          <th>by</th>
        </tr>
      </thead>
      <tbody>
        {bag.map(({ name, kind, ref, by }) => (
          <tr key={name}>
            <td>{name}</td>
            <td>{kind}</td>
            <td>{ref}</td>
            <td>{by}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function runStatus(state: TestReadResult | undefined): string | undefined {
  return state?.ending?.outcome ?? state?.status;
}

function WaitingForYou({ line, state, report, sendEvent, listFolder }: { line: LineView; state: TestReadResult | undefined; report: ReportVisit; sendEvent: SendEvent; listFolder: ListFolder | undefined }) {
  const waiting = waitingVisitsOf(state);
  if (waiting.length === 0) return null;

  return (
    <>
      <h2>Waiting for you</h2>
      {waiting.map((visit) => (
        <WaitingVisit
          key={visit.id}
          visitId={visit.id}
          description={descriptionOf(line, visit.nodeId)}
          actions={offeredTo(state, visit.id)}
          report={(answer) => report(visit.id, answer)}
          sendEvent={sendEvent}
          listFolder={listFolder}
        />
      ))}
    </>
  );
}

function descriptionOf(line: LineView, nodeId: string) {
  const station = line.nodes.find((node) => node.id === nodeId);

  return station?.description;
}

function offeredTo(state: TestReadResult | undefined, visitId: string) {
  return state?.actions[visitId] ?? [];
}
