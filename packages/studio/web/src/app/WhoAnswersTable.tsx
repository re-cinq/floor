import styles from "./screens.module.css";
import type { TestPreviewResult, WorkerClaims } from "@/socket/studio-connection";

type Row = TestPreviewResult["whoAnswers"][number];

const MS_PER_SECOND = 1000;
const CONNECTED_WITHIN_MS = 10_000;

interface Props {
  rows: Row[];
  now: number;
  workers: WorkerClaims;
}

export default function WhoAnswersTable({ rows, now, workers }: Props) {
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
            <td>{answerText(answeredBy, now, workers)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function answerText(answeredBy: Row["answeredBy"], now: number, workers: WorkerClaims): string {
  if (answeredBy.kind === "person") return "you (form or curl)";
  if (answeredBy.kind === "worker") return workerText(answeredBy.tag, now, workers);
  const model = answeredBy.model === undefined ? "its default model" : `model ${answeredBy.model}`;

  return `${answeredBy.vendor}, ${model}, on this machine`;
}

function workerText(tag: string, now: number, workers: WorkerClaims): string {
  const claim = workers.find((worker) => worker.tag === tag);
  const sinceClaim = claim ? now - Date.parse(claim.lastClaimAt) : Infinity;

  if (sinceClaim > CONNECTED_WITHIN_MS) return `your worker ${tag}: not connected`;

  return `your worker ${tag}: connected, last claim ${Math.round(sinceClaim / MS_PER_SECOND)}s ago`;
}
