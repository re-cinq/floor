import styles from "./screens.module.css";
import type { TestReadResult } from "@/socket/studio-connection";
import { costWording, dispatchWording, isCurrentVisit, outcomeWording, timeWording, totalOf } from "./test-visit-wording";

interface VisitSelection {
  selectedVisit: string | undefined;
  onSelectVisit: (visit: string) => void;
}

export default function VisitTable({ visits, runStatus, ending, openVisitFolder, selectedVisit, onSelectVisit, answers = {} }: { answers?: Record<string, string>; visits: TestReadResult["visits"]; runStatus: TestReadResult["status"] | undefined; ending?: { outcome: string }; openVisitFolder: (folder: string) => unknown } & VisitSelection) {
  return (
    <table className={styles.visits}>
      <thead>
        <tr>
          <th>Visit</th>
          <th>Node</th>
          <th>Outcome</th>
          <th>Time</th>
          <th>Cost</th>
          <th>Folder</th>
          <th>Who answers</th>
        </tr>
      </thead>
      <tbody>
        {visits.map((visit) => (
          <VisitRow key={visit.id} visit={visit} runStatus={runStatus} ending={ending} openVisitFolder={openVisitFolder} selectedVisit={selectedVisit} onSelectVisit={onSelectVisit} answer={answers[visit.nodeId]} />
        ))}
      </tbody>
      <tfoot>
        <TotalRow visits={visits} />
      </tfoot>
    </table>
  );
}

function VisitRow({ visit, answer, runStatus, ending, openVisitFolder, selectedVisit, onSelectVisit }: { answer: string | undefined; visit: TestReadResult["visits"][number]; runStatus: TestReadResult["status"] | undefined; ending?: { outcome: string }; openVisitFolder: (folder: string) => unknown } & VisitSelection) {
  const { folder } = visit;

  return (
    <tr aria-selected={visit.id === selectedVisit} aria-current={isCurrentVisit(visit, runStatus) ? "step" : undefined} onClick={() => onSelectVisit(visit.id)}>
      <td>{visit.label ?? visit.id}</td>
      <td>{visit.nodeId}</td>
      <td>
        {outcomeWording(visit, runStatus, ending)}
        <span className={styles.dispatch}>{dispatchWording(visit.dispatch)}</span>
      </td>
      <td>{timeWording(visit)}</td>
      <td>{costWording(visit.costUsd)}</td>
      <td>
        {folder && (
          <button aria-label={`Open visit folder ${visit.label ?? visit.id}`} onClick={(event) => {
              event.stopPropagation();
              openVisitFolder(folder);
            }}>
            Open
          </button>
        )}
      </td>
      <td>{answer}</td>
    </tr>
  );
}

function TotalRow({ visits }: { visits: TestReadResult["visits"] }) {
  const total = totalOf(visits);

  return (
    <tr>
      <td>Total</td>
      <td></td>
      <td></td>
      <td>{timeWording(total)}</td>
      <td>{costWording(total.costUsd)}</td>
      <td></td>
      <td></td>
    </tr>
  );
}
