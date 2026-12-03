import { useId } from "react";
import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";
import type { TestReadResult, VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitAnswer, type VisitAnswer } from "./use-visit-answer";
import { runRelative, visitLabelOf, visitMetaOf, visitTitleOf } from "./test-visit-wording";
import type { LineView } from "@protocol";

type VisitRow = TestReadResult["visits"][number];

interface VisitInspectorProps {
  run: string;
  folder: string | undefined;
  visit: VisitRow | undefined;
  station: LineView["nodes"][number] | undefined;
  controls: TestRunControls | undefined;
  onClose: () => void;
}

export default function VisitInspector({ run, folder, visit, station, controls, onClose }: VisitInspectorProps) {
  const answer = useVisitAnswer(controls, run, visit?.id ?? "");
  if (!visit || !station || !answer) return null;

  return (
    <InspectorSheet label={visitLabelOf(visit)} heading="Given" title={<><p className={styles.inspectorNode}>{visitTitleOf(visit)}</p><p>{visitMetaOf(visit, station)}</p></>} onClose={onClose}>
      <InspectorBody answer={answer} visit={visit} folder={folder} />
    </InspectorSheet>
  );
}

function InspectorBody({ answer, visit, folder }: { answer: VisitAnswer; visit: VisitRow; folder: string | undefined }) {
  if ("refusal" in answer) return <p role="alert">{answer.refusal}</p>;

  return (
    <>
      <GivenList given={answer.detail.given} />
      <CameOut outcome={visit.report?.outcome} produced={visit.report?.produced ?? {}} folder={folder} />
    </>
  );
}

function CameOut({ outcome, produced, folder }: { outcome: string | undefined; produced: Readonly<Record<string, string>>; folder: string | undefined }) {
  const headingId = useId();
  const values = Object.entries(produced).map(([name, value]) => ({ name, value: runRelative(folder, value) }));

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>What came out</h3>
      {outcome && <p>{outcome}</p>}
      {values.length > 0 && <NamedValues values={values} />}
    </section>
  );
}

function GivenList({ given }: { given: VisitDetail["given"] }) {
  return <NamedValues values={given.map(({ name, text, ref }) => ({ name, value: text ?? ref }))} valueClass={styles.givenText} />;
}

function NamedValues({ values, valueClass }: { values: ReadonlyArray<{ name: string; value: string }>; valueClass?: string }) {
  return (
    <dl>
      {values.map(({ name, value }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={valueClass}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
