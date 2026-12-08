import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./screens.module.css";
import lineStyles from "./line.module.css";
import type { LineView } from "@protocol";
import type { ReplayChange, ReplayFrom, ReportVisit, SendEvent } from "./stand-in-report";
import type { TestReadResult } from "@/socket/studio-connection";
import { useTestRun, type TestRunControls } from "./use-test-run";
import TestFloorPanel from "./TestFloorPanel";
import { FolderIcon } from "./icons";
import { ValueText } from "./ExternalLink";
import PermissionChoice, { type Permission } from "./PermissionChoice";
import VisitInspector from "./VisitInspector";
import { answeringOf, type AnsweringTools } from "./answering";
import { useCloseOnEscape } from "./use-close-on-escape";
import { useSelectWaitingVisit } from "./use-select-waiting-visit";
import VisitTable from "./VisitTable";
import { statusTone } from "./run-status-tone";
import { isInProgress } from "./in-progress-counts";
import { overlayOf, waitingOf } from "./run-overlay";
import { folderNameOf, latestVisitOf, visitOf } from "./test-visit-wording";
import { graphOf } from "@/graph/graph-of";
import { RunGraphView } from "@re-cinq/floor-graph";

interface TestRunScreenProps {
  line: LineView;
  run: string;
  controls: TestRunControls | undefined;
  barActions: HTMLElement | null;
  selectedVisit: string | undefined;
  onSelectVisit: (visit: string | undefined) => void;
  onReplayed: (run: string) => void;
  onOpenRun: (run: string) => void;
}

export default function TestRunScreen({ line, run, controls, barActions, selectedVisit, onSelectVisit, onReplayed, onOpenRun }: TestRunScreenProps) {
  const closeVisit = () => onSelectVisit(undefined);
  useCloseOnEscape(closeVisit);
  const { state, refusal, report, sendEvent, cancel, replay, openRunFolder, openVisitFolder } = useTestRun(controls, run);
  useSelectWaitingVisit(state, selectedVisit, onSelectVisit);
  const { chosen, setPicked, onRunAgain } = useReplayPermission(state, (visit, permission, change) => replay(visit, onReplayed, permission, change));

  return (
    <div className={lineStyles.screen}>
      <div className={`${styles.screen} ${styles.testRun}`}>
        <RunTitle lineId={line.id} state={state} cancel={cancel} onOpenRun={onOpenRun} permission={{ chosen, onChange: setPicked }} refusal={refusal} />
        <RunGraph line={line} state={state} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />
        <RunVisits state={state} openVisitFolder={openVisitFolder} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />
        {isInProgress(state?.status) && <TestFloorPanel line={line} controls={controls} />}
        <RunBag state={state} />
      </div>
      <OpenRunFolder slot={barActions} visible={Boolean(state)} onOpen={openRunFolder} />
      <SelectedVisitInspector line={line} run={run} state={state} selectedVisit={selectedVisit} controls={controls} report={report} sendEvent={sendEvent} onSelectVisit={onSelectVisit} onClose={closeVisit} onRunAgain={onRunAgain} />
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
  onRunAgain: ReplayFrom | undefined;
}

function SelectedVisitInspector({ line, run, state, selectedVisit, controls, report, sendEvent, onSelectVisit, onClose, onRunAgain }: SelectedVisitInspectorProps) {
  const visit = visitOf(state, selectedVisit);
  const station = line.nodes.find((node) => node.id === visit?.nodeId);
  const answering = answeringFor(state, visit, station?.station, { report, sendEvent, listFolder: controls?.listFolder });

  return <VisitInspector line={line.id} run={run} folder={state?.folder} visit={visit} station={station} controls={controls} visits={state?.visits ?? []} onSelectVisit={onSelectVisit} onClose={onClose} onRunAgain={onRunAgain} answering={answering} />;
}

function useReplayPermission(state: TestReadResult | undefined, replay: (visit: string, permission: Permission, change?: ReplayChange) => void) {
  const [picked, setPicked] = useState<Permission | undefined>(undefined);
  const chosen = picked ?? state?.permission ?? "acceptEdits";
  const onRunAgain: ReplayFrom | undefined = isInProgress(state?.status) ? undefined : (visit, change) => replay(visit, chosen, change);

  return { chosen, setPicked, onRunAgain };
}

function answeringFor(state: TestReadResult | undefined, visit: TestReadResult["visits"][number] | undefined, stationId: string | undefined, tools: AnsweringTools) {
  const visitId = visit?.id;
  const actions = visitId === undefined ? undefined : state?.actions[visitId];

  return answeringOf({ visitId, stationId, actions }, tools);
}

interface ReplayPermission {
  chosen: Permission;
  onChange: (permission: Permission) => void;
}

interface RunTitleProps {
  lineId: string;
  state: TestReadResult | undefined;
  cancel: () => void;
  onOpenRun: (run: string) => void;
  permission: ReplayPermission;
  refusal: string | undefined;
}

function RunTitle({ lineId, state, cancel, onOpenRun, permission, refusal }: RunTitleProps) {
  const status = runStatus(state);

  return (
    <header className={styles.runTitle}>
      <h1>{lineId} test run</h1>
      {state && status && <span role="status" className={styles.statusPill} data-tone={statusTone(state)}>{status}</span>}
      <ReplayOrigin replayOf={state?.replayOf} onOpenRun={onOpenRun} />
      <RunTitleAction status={state?.status} cancel={cancel} permission={permission} />
      <RunAlerts refusal={refusal} problem={state?.problem} />
    </header>
  );
}

function RunAlerts({ refusal, problem }: { refusal: string | undefined; problem: string | undefined }) {
  return (
    <>
      {refusal && <p role="alert">{refusal}</p>}
      {problem && <p role="alert">{problem}</p>}
    </>
  );
}

/** Cancel while the run goes, the permission its replays run under once it has ended, nothing before the run is read. */
function RunTitleAction({ status, cancel, permission }: { status: TestReadResult["status"] | undefined; cancel: () => void; permission: ReplayPermission }) {
  if (!status) return null;
  if (isInProgress(status)) return <button onClick={cancel}>Cancel</button>;

  return <PermissionChoice value={permission.chosen} onChange={permission.onChange} />;
}

function ReplayOrigin({ replayOf, onOpenRun }: { replayOf: { run: string; visit: string } | undefined; onOpenRun: (run: string) => void }) {
  if (!replayOf) return null;

  return (
    <p>
      Replayed from {replayOf.visit} of{" "}
      <button type="button" onClick={() => onOpenRun(replayOf.run)}>{folderNameOf(replayOf.run)}</button>
    </p>
  );
}

function OpenRunFolder({ slot, visible, onOpen }: { slot: HTMLElement | null; visible: boolean; onOpen: () => void }) {
  if (!slot || !visible) return null;

  return createPortal(<button className={styles.openRunFolder} onClick={onOpen}><FolderIcon />Open run folder</button>, slot);
}

function RunVisits({ state, openVisitFolder, selectedVisit, onSelectVisit }: { state: TestReadResult | undefined; openVisitFolder: (visit: string) => void; selectedVisit: string | undefined; onSelectVisit: (visit: string) => void }) {
  return <VisitTable visits={state?.visits ?? []} runStatus={state?.status} openVisitFolder={openVisitFolder} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} />;
}

function RunBag({ state }: { state: TestReadResult | undefined }) {
  const bag = state?.bag;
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
            <td><ValueText value={ref} /></td>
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
