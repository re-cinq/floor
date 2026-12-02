import type { TestReadResult } from "@/socket/studio-connection";
import type { ListFolder } from "./PathPicker";
import StandInReportForm from "./StandInReportForm";
import type { ReportOutcome, SendEvent } from "./stand-in-report";
import styles from "./stand-in-actions.module.css";

export type StandInAction = TestReadResult["actions"][string][number];

const isFieldless = (action: StandInAction) => action.kind === "report" && action.fields.length === 0;

export default function StandInActions({ actions, report, sendEvent, listFolder }: { actions: StandInAction[]; report: ReportOutcome; sendEvent: SendEvent; listFolder: ListFolder | undefined }) {
  const fieldless = actions.filter(isFieldless);

  return (
    <>
      {actions.filter((action) => !isFieldless(action)).map((action) => renderAction(action, report, sendEvent, listFolder))}
      {fieldless.length > 0 && <div className={styles.fieldlessRow}>{fieldless.map((action) => renderAction(action, report, sendEvent, listFolder))}</div>}
    </>
  );
}

function renderAction(action: StandInAction, report: ReportOutcome, sendEvent: SendEvent, listFolder: ListFolder | undefined) {
  if (action.kind === "event") return <button key={action.outcome} type="button" onClick={() => sendEvent(action.event, action.payload)}>Send {action.event}</button>;
  if (action.fields.length > 0) return <StandInReportForm key={action.outcome} outcome={action.outcome} description={action.description} fields={action.fields} report={report} listFolder={listFolder} />;

  return (
    <button key={action.outcome} type="button" title={action.description} onClick={() => report({ outcome: action.outcome, produced: {}, files: {} })}>
      {action.outcome}
    </button>
  );
}
