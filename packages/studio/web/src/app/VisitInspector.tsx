import { useId } from "react";
import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";
import type { TestReadResult, VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitAnswer, type VisitAnswer } from "./use-visit-answer";
import { visitLabelOf, visitMetaOf, visitTitleOf } from "./test-visit-wording";
import type { LineView } from "@protocol";

type VisitRow = TestReadResult["visits"][number];

interface VisitInspectorProps {
  run: string;
  visit: VisitRow | undefined;
  station: LineView["nodes"][number] | undefined;
  controls: TestRunControls | undefined;
  onClose: () => void;
}

export default function VisitInspector({ run, visit, station, controls, onClose }: VisitInspectorProps) {
  const answer = useVisitAnswer(controls, run, visit?.id ?? "");
  if (!visit || !station || !answer) return null;

  return (
    <InspectorSheet label={visitLabelOf(visit)} heading="Given" title={<><p className={styles.inspectorNode}>{visitTitleOf(visit)}</p><p>{visitMetaOf(visit, station)}</p></>} onClose={onClose}>
      <InspectorBody answer={answer} visit={visit} />
    </InspectorSheet>
  );
}

function InspectorBody({ answer, visit }: { answer: VisitAnswer; visit: VisitRow }) {
  if ("refusal" in answer) return <p role="alert">{answer.refusal}</p>;

  return (
    <>
      <GivenList given={answer.detail.given} />
      <CameOut outcome={visit.report?.outcome} />
    </>
  );
}

function CameOut({ outcome }: { outcome: string | undefined }) {
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId}>What came out</h3>
      <p>{outcome}</p>
    </section>
  );
}

function GivenList({ given }: { given: VisitDetail["given"] }) {
  return (
    <dl>
      {given.map(({ name, text, ref }) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd className={styles.givenText}>{text ?? ref}</dd>
        </div>
      ))}
    </dl>
  );
}
