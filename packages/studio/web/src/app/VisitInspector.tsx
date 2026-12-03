import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";
import type { TestReadResult } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitDetail } from "./use-visit-detail";

export default function VisitInspector({ run, visit, controls }: { run: string; visit: TestReadResult["visits"][number] | undefined; controls: TestRunControls | undefined }) {
  const detail = useVisitDetail(controls, run, visit?.id ?? "");
  if (!visit || !detail) return null;

  return (
    <InspectorSheet label={`Visit ${Number.parseInt(visit.id, 10)}, ${visit.nodeId}`} heading="Given" title={<p className={styles.inspectorNode}>{visit.id}</p>}>
      <dl>
        {detail.given.map(({ name, text, ref }) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd className={styles.givenText}>{text ?? ref}</dd>
          </div>
        ))}
      </dl>
    </InspectorSheet>
  );
}
