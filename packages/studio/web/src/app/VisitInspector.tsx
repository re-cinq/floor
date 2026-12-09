import { useId, useRef, useState, type ReactNode } from "react";
import InspectorSheet from "./InspectorSheet";
import ValueText from "./ValueText";
import InspectorTabs, { type InspectorTab, type TabChoice } from "./InspectorTabs";
import ReplayInputsForm from "./ReplayInputsForm";
import AnswerForm from "./AnswerForm";
import { useAnswer } from "./use-answer";
import { useInFlight } from "./use-in-flight";
import MockAnswer from "./MockAnswer";
import { useEarlierAnswers } from "./use-earlier-answers";
import WorkerAnswer from "./WorkerAnswer";
import type { ListFolder } from "./PathPicker";
import ReplayAnswerForm, { initialAnswerOf, type Replaying } from "./ReplayAnswerForm";
import type { ReportOutcome, ReplayFrom, SendEvent, StandInAction } from "./stand-in-report";
import type { ReportAction } from "./event-json";
import RunTranscript from "./RunTranscript";
import { openingTabOf } from "./visit-tabs";
import styles from "./line.module.css";
import screensStyles from "./screens.module.css";
import type { TestReadResult, VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitAnswer, type VisitAnswer } from "./use-visit-answer";
import { runRelative, visitLabelOf, nextVisitOf, visitFactsOf, visitTitleOf, outcomeLineOf, givenMarkOf, fileWording, type Mark, type VisitFacts } from "./test-visit-wording";
import { isBlobHash, type LineView, type ProducedFile } from "@protocol";

type VisitRow = TestReadResult["visits"][number];

export interface Answering {
  stationId: string;
  actions: StandInAction[];
  report: ReportOutcome;
  sendEvent: SendEvent;
  listFolder: ListFolder | undefined;
}

interface VisitInspectorProps {
  line: string;
  run: string;
  folder: string | undefined;
  visit: VisitRow | undefined;
  station: LineView["nodes"][number] | undefined;
  controls: TestRunControls | undefined;
  visits: readonly VisitRow[];
  onSelectVisit: (visit: string) => void;
  onClose: () => void;
  onRunAgain?: ReplayFrom;
  answering?: Answering;
}

export default function VisitInspector({ line, run, folder, visit, station, controls, visits, onSelectVisit, onClose, onRunAgain, answering }: VisitInspectorProps) {
  const answer = useVisitAnswer(controls, run, visit);
  const tabChoice = useTabChoice(visit, answering);
  if (!visit || !station || !answer) return null;

  return (
    <InspectorSheet label={visitLabelOf(visit)} heading="Given" title={<VisitHeading title={visitTitleOf(visit)} facts={visitFactsOf(visit, station)} />} actions={<RunAgain visit={visit.id} onRunAgain={onRunAgain} />} onClose={onClose}>
      <InspectorBody line={line} run={run} tabChoice={tabChoice} controls={controls} answer={answer} visit={visit} outcomeLine={outcomeLineFor(visit, station)} visits={visits} folder={folder} onSelectVisit={onSelectVisit} answering={answering} onRunAgain={onRunAgain} />
    </InspectorSheet>
  );
}

function VisitHeading({ title, facts }: { title: string; facts: VisitFacts }) {
  return (
    <>
      <p className={styles.inspectorNode}>{title}</p>
      <p data-meta><span data-role>{facts.role}</span>{[facts.station, facts.round].filter(Boolean).map((part) => ` · ${part}`)}</p>
      {facts.description && <p data-description>{facts.description}</p>}
      {facts.floorVisit && <p data-floor-visit>{facts.floorVisit}</p>}
    </>
  );
}

function useTabChoice(visit: VisitRow | undefined, answering: Answering | undefined): TabChoice {
  const [chosenTab, setChosenTab] = useState<InspectorTab>();

  const openingTabs = useRef(new Map<string, InspectorTab>());
  if (visit && !openingTabs.current.has(visit.id)) openingTabs.current.set(visit.id, openingTabOf({ report: visit.report, isAnswerable: Boolean(answering) }));

  return { tab: chosenTab ?? (visit && openingTabs.current.get(visit.id)), choose: setChosenTab };
}

function RunAgain({ visit, onRunAgain }: { visit: string; onRunAgain: ReplayFrom | undefined }) {
  const { isInFlight, track } = useInFlight();
  if (!onRunAgain) return null;

  return (
    <div data-actions>
      <button type="button" disabled={isInFlight} onClick={() => track(onRunAgain(visit))}>Run again from here</button>
    </div>
  );
}

interface InspectorBodyProps {
  run: string;
  line: string;
  tabChoice: TabChoice;
  controls: TestRunControls | undefined;
  answer: VisitAnswer;
  visit: VisitRow;
  outcomeLine: string | undefined;
  visits: readonly VisitRow[];
  folder: string | undefined;
  onSelectVisit: (visit: string) => void;
  answering: Answering | undefined;
  onRunAgain: ReplayFrom | undefined;
}

function InspectorBody({ line, run, tabChoice, controls, answer, visit, outcomeLine, visits, folder, onSelectVisit, answering, onRunAgain }: InspectorBodyProps) {
  if ("refusal" in answer) return <p role="alert">{answer.refusal}</p>;

  const wentIn = <WentIn detail={answer.detail} replayInputs={replayInputsOf(visit, onRunAgain, controls)} onFloor={visit.floorVisitId !== undefined} />;
  const cameOut = <OutcomePane line={line} run={run} controls={controls} visit={visit} answering={answering} replaying={replayingOf(visit, answer.detail.answerActions, onRunAgain, controls)} cameOut={(action) => <CameOut action={action} openFile={controls?.openFile} outcomeLine={outcomeLine} error={visit.report?.error} produced={visit.report?.produced ?? {}} storedFiles={answer.detail.produced ?? []} folder={folder} nextVisit={nextVisitOf(visits, visit, answer.detail.next)} onSelectVisit={onSelectVisit} />} />;

  return (
    <div className={styles.visitTabs}>
      <InspectorTabs keepMounted tabs={["What went in", "What came out"]} tabChoice={tabChoice} panels={{ "What went in": wentIn, "What came out": cameOut }} />
    </div>
  );
}

function WentIn({ detail, replayInputs, onFloor }: { detail: VisitDetail; replayInputs: ReplayInputs | undefined; onFloor: boolean }) {
  const given = <GivenPanel given={detail.given} replayInputs={replayInputs} />;
  if (detail.prompt === undefined && detail.transcript === undefined) return given;

  return (
    <>
      <WentInSection title="Given">{given}</WentInSection>
      {detail.prompt !== undefined && <WentInSection title="Prompt"><VisitPrompt text={detail.prompt} cut={detail.promptCut} onFloor={onFloor} /></WentInSection>}
      {detail.transcript !== undefined && <WentInSection title="Transcript"><VisitTranscript lines={detail.transcript} cut={detail.transcriptCut} onFloor={onFloor} /></WentInSection>}
    </>
  );
}

function WentInSection({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>{title}</h3>
      {children}
    </section>
  );
}

function replayingOf(visit: VisitRow, actions: ReportAction[], onRunAgain: ReplayFrom | undefined, controls: TestRunControls | undefined): Replaying | undefined {
  if (!onRunAgain || !visit.report || actions.length === 0) return undefined;

  return { actions, initial: initialAnswerOf(visit.report, actions), listFolder: controls?.listFolder, onReplay: (answer) => onRunAgain(visit.id, { answer }) };
}

interface OutcomePaneProps {
  run: string;
  line: string;
  controls: TestRunControls | undefined;
  visit: VisitRow;
  answering: Answering | undefined;
  replaying: Replaying | undefined;
  cameOut: (action: ReactNode) => ReactNode;
}

function OutcomePane({ line, run, controls, visit, answering, replaying, cameOut }: OutcomePaneProps) {
  if (replaying) return <ReplayablePane key={visit.id} line={line} controls={controls} visit={visit} replaying={replaying} cameOut={cameOut} />;
  if (!answering) return cameOut(null);

  return (
    <AnswerPage key={visit.id} line={line} run={run} controls={controls} visit={visit} answering={answering} />
  );
}

interface AnswerPageProps {
  run: string;
  line: string;
  controls: TestRunControls | undefined;
  visit: VisitRow;
  answering: Answering;
}

interface ReplayablePaneProps {
  line: string;
  controls: TestRunControls | undefined;
  visit: VisitRow;
  replaying: Replaying;
  cameOut: (action: ReactNode) => ReactNode;
}

function ReplayablePane({ line, controls, visit, replaying, cameOut }: ReplayablePaneProps) {
  const [isEditing, setIsEditing] = useState(false);
  if (!isEditing) return cameOut(<button type="button" onClick={() => setIsEditing(true)}>Edit the answer</button>);

  return <EditingReplay line={line} controls={controls} visit={visit} replaying={replaying} onCancel={() => setIsEditing(false)} />;
}

interface EditingReplayProps {
  line: string;
  controls: TestRunControls | undefined;
  visit: VisitRow;
  replaying: Replaying;
  onCancel: () => void;
}

function EditingReplay({ line, controls, visit, replaying, onCancel }: EditingReplayProps) {
  const earlier = useEarlierAnswers(controls, line, visit.nodeId);

  return <ReplayAnswerForm {...replaying} earlier={earlier} node={visit.nodeId} onCancel={onCancel} />;
}

function AnswerPage({ line, run, controls, visit, answering }: AnswerPageProps) {
  const { stationId, ...formTools } = answering;
  const answer = useAnswer(answering.actions);
  const earlier = useEarlierAnswers(controls, line, visit.nodeId);
  const form = <AnswerForm {...formTools} answer={answer} earlier={earlier} node={visit.nodeId} mock={<MockAnswer controls={controls} run={run} visit={visit.id} actions={answering.actions} answer={answer} />} />;
  const { floorVisitId } = visit;

  return (
    <>
      {form}
      {floorVisitId !== undefined && <WorkerAnswer controls={controls} floorVisitId={floorVisitId}actions={answering.actions} answer={answer} nodeId={visit.nodeId} stationId={stationId} />}
    </>
  );
}

function VisitTranscript({ lines, cut, onFloor }: { lines: NonNullable<VisitDetail["transcript"]>; cut: VisitDetail["transcriptCut"]; onFloor: boolean }) {
  return (
    <>
      <RunTranscript lines={lines} standalone={false} />
      {cut && <CutNotice limit="1 MiB" remainder={`the whole transcript is in ${onFloor ? "the visit's records on the floor" : "transcript.jsonl in the visit's folder"}`} />}
    </>
  );
}

function VisitPrompt({ text, cut, onFloor }: { text: VisitDetail["prompt"]; cut: VisitDetail["promptCut"]; onFloor: boolean }) {
  return (
    <>
      <p className={styles.givenText}>{text}</p>
      {cut && <CutNotice limit="64 KiB" remainder={onFloor ? "the floor keeps only the first 64 KiB of the prompt" : "the whole prompt is in prompt.md in the visit's folder"} />}
    </>
  );
}

function CutNotice({ limit, remainder }: { limit: string; remainder: string }) {
  return <p>{`Cut at ${limit}; ${remainder}.`}</p>;
}

interface ProducedSource {
  produced: Readonly<Record<string, string>>;
  storedFiles: readonly ProducedFile[];
  folder: string | undefined;
  openFile: TestRunControls["openFile"] | undefined;
}

interface CameOutProps extends ProducedSource {
  action: ReactNode;
  outcomeLine: string | undefined;
  error: string | undefined;
  nextVisit: VisitRow | undefined;
  onSelectVisit: (visit: string) => void;
}

function CameOut({ action, outcomeLine, error, nextVisit, onSelectVisit, ...source }: CameOutProps) {
  const values = producedRowsOf(source);

  const isUnanswered = allEmpty([outcomeLine, error, values.length, nextVisit, action]);

  return (
    <>
      {outcomeLine && <OutcomeLine line={outcomeLine} />}
      {error && <p data-error>{error}</p>}
      {values.length > 0 && <NamedValues values={values} />}
      {nextVisit && <button type="button" className={styles.nextVisit} onClick={() => onSelectVisit(nextVisit.id)}>Next: {visitTitleOf(nextVisit)}</button>}
      {action}
      {isUnanswered && <p>This visit has no answer.</p>}
    </>
  );
}

function producedRowsOf({ produced, storedFiles, folder, openFile }: ProducedSource) {
  return Object.entries(produced).map(([name, value]) => {
    const stored = isBlobHash(value) ? storedFiles.find((file) => file.name === name) : undefined;

    return stored ? storedRowOf(stored, openFile) : { name, value: isBlobHash(value) ? fileWording() : runRelative(folder, value) };
  });
}

function storedRowOf(stored: ProducedFile, openFile: TestRunControls["openFile"] | undefined) {
  const { path } = stored;
  const open = stored.found && path !== undefined && openFile ? () => openFile(path) : undefined;

  return { ...fileRowOf({ ...stored, kind: "file", ...(!stored.found && { missing: true as const }) }), open };
}

function OutcomeLine({ line }: { line: string }) {
  const [outcome = line, ...reason] = line.split(" · ");

  return <p data-outcome><b>{outcome}</b>{reason.length > 0 && ` · ${reason.join(" · ")}`}</p>;
}

function allEmpty(parts: ReadonlyArray<unknown>): boolean {
  return parts.every((part) => !part);
}

function replayInputsOf(visit: VisitRow, onRunAgain: ReplayFrom | undefined, controls: TestRunControls | undefined): ReplayInputs | undefined {
  if (!onRunAgain || !visit.report) return undefined;

  return { listFolder: controls?.listFolder, onReplay: (needs) => onRunAgain(visit.id, { needs }) };
}

interface ReplayInputs {
  listFolder: ListFolder | undefined;
  onReplay: (needs: Record<string, string>) => unknown;
}

function GivenPanel({ given, replayInputs }: { given: VisitDetail["given"]; replayInputs: ReplayInputs | undefined }) {
  const [isEditing, setIsEditing] = useState(false);
  if (isEditing && replayInputs) return <ReplayInputsForm given={given} {...replayInputs} onCancel={() => setIsEditing(false)} />;

  return (
    <>
      <GivenList given={given} />
      {replayInputs && <button type="button" onClick={() => setIsEditing(true)}>Edit inputs</button>}
    </>
  );
}

function GivenList({ given }: { given: VisitDetail["given"] }) {
  return <NamedValues values={given.map((need) => fileRowOf(need))} />;
}

function fileRowOf(need: { name: string; kind: string; ref: string; text?: string; unreadable?: string; missing?: true; binary?: true; cut?: true; size?: number }) {
  return { name: need.name, value: givenValueOf(need.text, need.ref, need.unreadable), isExcerpt: need.kind === "file" && need.text !== undefined, mark: givenMarkOf(need) };
}

function givenValueOf(text: string | undefined, ref: string, unreadable: string | undefined): string {
  if (unreadable !== undefined) return `unreadable: ${unreadable}`;

  return text ?? (isBlobHash(ref) ? fileWording() : ref);
}

function NamedValues({ values }: { values: ReadonlyArray<{ name: string; value: string; isExcerpt?: boolean; mark?: Mark; open?: () => unknown }> }) {
  return (
    <dl>
      {values.map(({ name, value, isExcerpt, mark, open }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={isExcerpt ? styles.givenText : undefined}><ValueText value={value} />{mark && <> <span className={screensStyles.statusPill} data-tone={mark.tone}>{mark.text}</span></>}{open && <> <button type="button" data-quiet onClick={open}>Open file</button></>}</dd>
        </div>
      ))}
    </dl>
  );
}

function outcomeLineFor(visit: VisitRow, station: LineView["nodes"][number]): string | undefined {
  const outcome = visit.report?.outcome;

  return outcome === undefined ? undefined : outcomeLineOf(outcome, station.outcomeDescriptions?.[outcome]);
}
