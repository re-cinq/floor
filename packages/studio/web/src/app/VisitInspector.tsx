import InspectorSheet from "./InspectorSheet";
import styles from "./line.module.css";
import type { TestReadResult } from "@/socket/studio-connection";
import type { TestRunControls } from "./use-test-run";
import { useVisitDetail } from "./use-visit-detail";
import { visitMetaOf, visitTitleOf } from "./test-visit-wording";
import type { LineView } from "@protocol";

export default function VisitInspector({ run, visit, station, controls, onClose }: { run: string; station: LineView["nodes"][number] | undefined; visit: TestReadResult["visits"][number] | undefined; controls: TestRunControls | undefined; onClose: () => void }) {
  const detail = useVisitDetail(controls, run, visit?.id ?? "");
  if (!visit || !station || !detail) return null;

  return (
    <InspectorSheet label={`Visit ${Number.parseInt(visit.id, 10)}, ${visit.nodeId}`} heading="Given" title={<><p className={styles.inspectorNode}>{visitTitleOf(visit)}</p><p>{visitMetaOf(visit, station)}</p></>} onClose={onClose}>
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
