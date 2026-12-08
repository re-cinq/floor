import styles from "./screens.module.css";
import type { TestPreviewResult } from "@/socket/studio-connection";

type Row = TestPreviewResult["whoAnswers"][number];

export default function WhoAnswersTable({ rows }: { rows: Row[] }) {
  return (
    <table aria-label="Stations" className={styles.bag}>
      <thead>
        <tr>
          <th>station</th>
          <th>who answers</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ nodeId, stationId, answeredBy }) => (
          <tr key={nodeId}>
            <td>{stationId}</td>
            <td>{answerText(answeredBy)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function answerText(answeredBy: Row["answeredBy"]): string {
  if (answeredBy.kind === "person") return "you (form or curl)";
  if (answeredBy.kind === "worker") return `your worker ${answeredBy.tag}`;
  const model = answeredBy.model === undefined ? "its default model" : `model ${answeredBy.model}`;

  return `${answeredBy.vendor}, ${model}, on this machine`;
}
