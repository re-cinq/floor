import { useId, type ReactNode } from "react";
import InspectorSheet from "./InspectorSheet";
import InspectorTabs, { type InspectorTab } from "./InspectorTabs";
import AnswerForm from "./AnswerForm";
import { useAnswer } from "./use-answer";
import EventJsonTab from "./EventJsonTab";
import type { ListFolder } from "./PathPicker";
import type { ReportOutcome, SendEvent, StandInAction } from "./stand-in-report";
import RunTranscript from "./RunTranscript";
import styles from "./line.module.css";
import type { TestReadResult, VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitAnswer, type VisitAnswer } from "./use-visit-answer";
import { runRelative, visitLabelOf, nextVisitOf, visitMetaOf, visitTitleOf, outcomeLineOf } from "./test-visit-wording";
import type { LineView } from "@protocol";

type VisitRow = TestReadResult["visits"][number];

export interface Answering {
  stationId: string;
  actions: StandInAction[];
  report: ReportOutcome;
  sendEvent: SendEvent;
  listFolder: ListFolder | undefined;
}

interface VisitInspectorProps {
  run: string;
  folder: string | undefined;
  visit: VisitRow | undefined;
  station: LineView["nodes"][number] | undefined;
  controls: TestRunControls | undefined;
  visits: readonly VisitRow[];
  onSelectVisit: (visit: string) => void;
  onClose: () => void;
  onRunAgain?: (visit: string) => void;
  answering?: Answering;
}

export default function VisitInspector({ run, folder, visit, station, controls, visits, onSelectVisit, onClose, onRunAgain, answering }: VisitInspectorProps) {
  const answer = useVisitAnswer(controls, run, visit?.id ?? "");
  if (!visit || !station || !answer) return null;

  return (
    <InspectorSheet label={visitLabelOf(visit)} heading="Given" title={<><p className={styles.inspectorNode}>{visitTitleOf(visit)}</p><p>{visitMetaOf(visit, station)}</p></>} actions={<RunAgain visit={visit.id} onRunAgain={onRunAgain} />} onClose={onClose}>
      <InspectorBody controls={controls} answer={answer} visit={visit} outcomeLine={outcomeLineFor(visit, station)} visits={visits} folder={folder} onSelectVisit={onSelectVisit} answering={answering} />
    </InspectorSheet>
  );
}

function RunAgain({ visit, onRunAgain }: { visit: string; onRunAgain: ((visit: string) => void) | undefined }) {
  if (!onRunAgain) return null;

  return <button type="button" onClick={() => onRunAgain(visit)}>Run again from here</button>;
}

interface InspectorBodyProps {
  controls: TestRunControls | undefined;
  answer: VisitAnswer;
  visit: VisitRow;
  outcomeLine: string | undefined;
  visits: readonly VisitRow[];
  folder: string | undefined;
  onSelectVisit: (visit: string) => void;
  answering: Answering | undefined;
}

function InspectorBody({ controls, answer, visit, outcomeLine, visits, folder, onSelectVisit, answering }: InspectorBodyProps) {
  if ("refusal" in answer) return <p role="alert">{answer.refusal}</p>;

  return (
    <div className={styles.visitSplit}>
      <Pane title="What went in">
        <InspectorTabs tabs={tabsOf(answer.detail)} panels={{ Given: <GivenList given={answer.detail.given} />, Prompt: <VisitPrompt text={answer.detail.prompt} cut={answer.detail.promptCut} />, Transcript: answer.detail.transcript && <VisitTranscript lines={answer.detail.transcript} cut={answer.detail.transcriptCut} /> }} />
      </Pane>
      <OutcomePane controls={controls} visit={visit} answering={answering} cameOut={<CameOut outcomeLine={outcomeLine} error={visit.report?.error} produced={visit.report?.produced ?? {}} folder={folder} nextVisit={nextVisitOf(visits, visit, answer.detail.next)} onSelectVisit={onSelectVisit} />} />
    </div>
  );
}

function OutcomePane({ controls, visit, answering, cameOut }: { controls: TestRunControls | undefined; visit: VisitRow; answering: Answering | undefined; cameOut: ReactNode }) {
  if (!answering) return cameOut;

  return (
    <Pane title="What came out">
      <AnswerTabs key={visit.id} controls={controls} visit={visit} answering={answering} />
    </Pane>
  );
}

interface AnswerTabsProps {
  controls: TestRunControls | undefined;
  visit: VisitRow;
  answering: Answering;
}

function AnswerTabs({ controls, visit, answering }: AnswerTabsProps) {
  const { stationId, ...formTools } = answering;
  const answer = useAnswer(answering.actions);
  const form = <AnswerForm {...formTools} answer={answer} />;
  if (visit.kind !== "service") return form;

  const eventJson = <EventJsonTab controls={controls} floorVisitId={visit.floorVisitId} actions={answering.actions} answer={answer} nodeId={visit.nodeId} stationId={stationId} />;

  return <InspectorTabs tabs={["Fields", "Event JSON"]} panels={{ Fields: form, "Event JSON": eventJson }} />;
}

function VisitTranscript({ lines, cut }: { lines: NonNullable<VisitDetail["transcript"]>; cut: VisitDetail["transcriptCut"] }) {
  return (
    <>
      <RunTranscript lines={lines} />
      {cut && <CutNotice limit="1 MiB" what="transcript" file="transcript.jsonl" />}
    </>
  );
}

function VisitPrompt({ text, cut }: { text: VisitDetail["prompt"]; cut: VisitDetail["promptCut"] }) {
  return (
    <>
      <p className={styles.givenText}>{text}</p>
      {cut && <CutNotice limit="64 KiB" what="prompt" file="prompt.md" />}
    </>
  );
}

function CutNotice({ limit, what, file }: { limit: string; what: string; file: string }) {
  return <p>{`Cut at ${limit}; the whole ${what} is in ${file} in the visit's folder.`}</p>;
}

function tabsOf(detail: VisitDetail): InspectorTab[] {
  const tabs: InspectorTab[] = detail.prompt === undefined ? ["Given"] : ["Given", "Prompt"];

  return detail.transcript === undefined ? tabs : [...tabs, "Transcript"];
}

function CameOut({ outcomeLine, error, produced, folder, nextVisit, onSelectVisit }: { outcomeLine: string | undefined; error: string | undefined; produced: Readonly<Record<string, string>>; folder: string | undefined; nextVisit: VisitRow | undefined; onSelectVisit: (visit: string) => void }) {
  const values = Object.entries(produced).map(([name, value]) => ({ name, value: runRelative(folder, value) }));

  return (
    <Pane title="What came out">
      {outcomeLine && <p>{outcomeLine}</p>}
      {error && <p data-error>{error}</p>}
      {values.length > 0 && <NamedValues values={values} />}
      {nextVisit && <button type="button" className={styles.nextVisit} onClick={() => onSelectVisit(nextVisit.id)}>Next: {visitTitleOf(nextVisit)}</button>}
    </Pane>
  );
}

function Pane({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();

  return (
    <section className={styles.visitPane} aria-labelledby={headingId}>
      <h3 id={headingId}>{title}</h3>
      {children}
    </section>
  );
}

function GivenList({ given }: { given: VisitDetail["given"] }) {
  return <NamedValues values={given.map(({ name, kind, text, ref, unreadable }) => ({ name, value: givenValueOf(text, ref, unreadable), isExcerpt: kind === "file" && text !== undefined }))} />;
}

function givenValueOf(text: string | undefined, ref: string, unreadable: string | undefined): string {
  return unreadable === undefined ? (text ?? ref) : `unreadable: ${unreadable}`;
}

function NamedValues({ values }: { values: ReadonlyArray<{ name: string; value: string; isExcerpt?: boolean }> }) {
  return (
    <dl>
      {values.map(({ name, value, isExcerpt }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={isExcerpt ? styles.givenText : undefined}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function outcomeLineFor(visit: VisitRow, station: LineView["nodes"][number]): string | undefined {
  const outcome = visit.report?.outcome;

  return outcome === undefined ? undefined : outcomeLineOf(outcome, station.outcomeDescriptions?.[outcome]);
}
