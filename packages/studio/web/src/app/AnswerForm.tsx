import { useId, useState } from "react";
import type { ListFolder } from "./PathPicker";
import { ReportFields } from "./StandInReportForm";
import type { StandInAction } from "./StandInActions";
import { filesOf, producedOf, refusalOf, type Produced, type ReportOutcome, type SendEvent } from "./stand-in-report";

interface AnswerFormProps {
  actions: StandInAction[];
  report: ReportOutcome;
  sendEvent: SendEvent;
  listFolder: ListFolder | undefined;
}

export default function AnswerForm({ actions, report, sendEvent, listFolder }: AnswerFormProps) {
  const [chosenOutcome, setChosenOutcome] = useState<string>();
  const [entered, setEntered] = useState<Produced>({});
  const [picked, setPicked] = useState<Produced>({});
  const [refusal, setRefusal] = useState<string>();
  const groupName = useId();
  const chosen = actions.find((action) => action.outcome === chosenOutcome) ?? actions[0];
  const fields = chosen.kind === "report" ? chosen.fields : [];

  const submit = () => {
    if (chosen.kind === "event") return sendEvent(chosen.event, chosen.payload);
    const refused = refusalOf(fields, entered, picked);
    setRefusal(refused);
    if (refused) return;
    report({ outcome: chosen.outcome, produced: producedOf(fields, entered), files: filesOf(fields, entered, picked) });
  };

  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <div role="radiogroup" aria-label="Your answer">
        {actions.map((action) => <ActionChoice key={action.outcome} action={action} groupName={groupName} isChosen={action.outcome === chosen.outcome} onChoose={() => setChosenOutcome(action.outcome)} />)}
      </div>
      <ReportFields fields={fields} entered={entered} picked={picked} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
      <button type="button" onClick={submit}>
        {chosen.kind === "event" ? `Send ${chosen.event}` : `Report ${chosen.outcome}`}
      </button>
      {refusal && <p role="alert">{refusal}</p>}
    </form>
  );
}

function ActionChoice({ action, groupName, isChosen, onChoose }: { action: StandInAction; groupName: string; isChosen: boolean; onChoose: () => void }) {
  const descriptionId = useId();
  const description = action.kind === "report" ? action.description : undefined;

  return (
    <div>
      <label>
        <input type="radio" name={groupName} checked={isChosen} onChange={onChoose} aria-describedby={description ? descriptionId : undefined} />
        {action.outcome}
      </label>
      {description && <p id={descriptionId}>{description}</p>}
    </div>
  );
}
