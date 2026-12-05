import { useId, useState, type ReactNode } from "react";
import type { Answer } from "./use-answer";
import type { ListFolder } from "./PathPicker";
import styles from "./answer-form.module.css";
import EarlierFill from "./EarlierFill";
import type { EarlierAnswers } from "@/socket/studio-connection";
import EditedNote from "./EditedNote";
import ReportFields, { type Was } from "./ReportFields";
import { filesOf, producedOf, refusalOf, shownOf, type StandInAction, type ReportOutcome, type SendEvent } from "./stand-in-report";

interface AnswerFormProps {
  actions: StandInAction[];
  report: ReportOutcome;
  sendEvent?: SendEvent;
  listFolder: ListFolder | undefined;
  answer: Answer;
  verb?: string;
  was?: Was;
  earlier?: EarlierAnswers;
  node?: string;
  mock?: ReactNode;
}

export default function AnswerForm({ actions, report, sendEvent, listFolder, answer, verb = "Report", was, earlier, node, mock }: AnswerFormProps) {
  const { chosen, choose, entered, setEntered, picked, setPicked, sides, setSide } = answer;
  const [refusal, setRefusal] = useState<string>();
  const groupName = useId();
  const fields = chosen.kind === "report" ? chosen.fields : [];

  const submit = () => {
    if (chosen.kind === "event") return sendEvent?.(chosen.event, chosen.payload);
    const shown = shownOf(fields, sides, entered, picked);
    const refused = refusalOf(fields, shown.entered, shown.picked);
    setRefusal(refused);
    if (refused) return;
    report({ outcome: chosen.outcome, produced: producedOf(fields, shown.entered), files: filesOf(fields, shown.entered, shown.picked) });
  };

  return (
    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <EarlierFill earlier={earlier} node={node} actions={actions} fill={answer.fill} />
      {mock}
      <p className={styles.outcomeLabel}>Outcome</p>
      <div role="radiogroup" aria-label="Outcome" className={styles.outcomes}>
        {actions.map((action) => <ActionChoice key={action.outcome} action={action} groupName={groupName} isChosen={action.outcome === chosen.outcome} onChoose={() => { choose(action.outcome); setRefusal(undefined); }} />)}
      </div>
      <OutcomeChange was={was?.outcome} chosen={chosen.outcome} />
      <ReportFields fields={fields} entered={entered} picked={picked} sides={sides} setSide={setSide} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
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
  const nameId = useId();
  const description = action.kind === "report" ? action.description : undefined;

  return (
    <label className={styles.outcome}>
      <span className={styles.outcomeName}>
        <input type="radio" name={groupName} checked={isChosen} onChange={onChoose} aria-labelledby={nameId} aria-describedby={description ? descriptionId : undefined} />
        <span id={nameId}>{action.outcome}</span>
      </span>
      {description && <span id={descriptionId} className={styles.description}>{description}</span>}
    </label>
  );
}
