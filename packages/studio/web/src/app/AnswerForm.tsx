import { useId, useState } from "react";
import type { Answer } from "./use-answer";
import type { ListFolder } from "./PathPicker";
import EditedNote from "./EditedNote";
import ReportFields, { type Was } from "./ReportFields";
import { filesOf, producedOf, refusalOf, type StandInAction, type ReportOutcome, type SendEvent } from "./stand-in-report";

interface AnswerFormProps {
  actions: StandInAction[];
  report: ReportOutcome;
  sendEvent?: SendEvent;
  listFolder: ListFolder | undefined;
  answer: Answer;
  verb?: string;
  was?: Was;
}

export default function AnswerForm({ actions, report, sendEvent, listFolder, answer, verb = "Report", was }: AnswerFormProps) {
  const { chosen, choose, entered, setEntered, picked, setPicked } = answer;
  const [refusal, setRefusal] = useState<string>();
  const groupName = useId();
  const fields = chosen.kind === "report" ? chosen.fields : [];

  const submit = () => {
    if (chosen.kind === "event") return sendEvent?.(chosen.event, chosen.payload);
    const refused = refusalOf(fields, entered, picked);
    setRefusal(refused);
    if (refused) return;
    report({ outcome: chosen.outcome, produced: producedOf(fields, entered), files: filesOf(fields, entered, picked) });
  };

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div role="radiogroup" aria-label="Your answer">
        {actions.map((action) => <ActionChoice key={action.outcome} action={action} groupName={groupName} isChosen={action.outcome === chosen.outcome} onChoose={() => { choose(action.outcome); setRefusal(undefined); }} />)}
      </div>
      <OutcomeChange was={was?.outcome} chosen={chosen.outcome} />
      <ReportFields fields={fields} entered={entered} picked={picked} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
      <button type="submit">
        {chosen.kind === "event" ? `Send ${chosen.event}` : `${verb} ${chosen.outcome}`}
      </button>
      {refusal && <p role="alert">{refusal}</p>}
    </form>
  );
}

function OutcomeChange({ was, chosen }: { was: string | undefined; chosen: string }) {
  return was && was !== chosen ? <EditedNote was={was} /> : null;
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
