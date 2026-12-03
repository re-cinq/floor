import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";
import type { TestReadResult, VisitDetail } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitDetail, type VisitAnswer } from "./use-visit-detail";
import { visitLabelOf, visitMetaOf, visitTitleOf } from "./test-visit-wording";
import type { LineView } from "@protocol";

interface VisitInspectorProps {
  run: string;
  visit: TestReadResult["visits"][number] | undefined;
  station: LineView["nodes"][number] | undefined;
  controls: TestRunControls | undefined;
  onClose: () => void;
}

export default function VisitInspector({ run, visit, station, controls, onClose }: VisitInspectorProps) {
  const answer = useVisitDetail(controls, run, visit?.id ?? "");
  if (!visit || !station || !answer) return null;

  return (
    <InspectorSheet label={visitLabelOf(visit)} heading="Given" title={<><p className={styles.inspectorNode}>{visitTitleOf(visit)}</p><p>{visitMetaOf(visit, station)}</p></>} onClose={onClose}>
      <InspectorBody answer={answer} />
    </InspectorSheet>
  );
}

function InspectorBody({ answer }: { answer: VisitAnswer }) {
  return answer.refusal ? <p role="alert">{answer.refusal}</p> : <GivenList given={answer.detail?.given ?? []} />;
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
