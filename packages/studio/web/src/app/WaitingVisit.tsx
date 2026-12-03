import { useId } from "react";
import type { ListFolder } from "./PathPicker";
import StandInActions, { type StandInAction } from "./StandInActions";
import type { ReportOutcome, SendEvent } from "./stand-in-report";

export default function WaitingVisit({ visitId, description, actions, report, sendEvent, listFolder }: { visitId: string; description?: string; actions: StandInAction[]; report: ReportOutcome; sendEvent: SendEvent; listFolder: ListFolder | undefined }) {
  const descriptionId = useId();

  return (
    <section aria-label={visitId} aria-describedby={description ? descriptionId : undefined}>
      <h3>{visitId}</h3>
      {description && <p id={descriptionId}>{description}</p>}
      <StandInActions actions={actions} report={report} sendEvent={sendEvent} listFolder={listFolder} />
    </section>
  );
}
