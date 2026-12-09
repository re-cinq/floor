import { useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { Answer } from "./use-answer";
import type { ListFolder } from "./PathPicker";
import styles from "./answer-form.module.css";
import { isReport, outputsOf } from "./event-json";
import { useInFlight } from "./use-in-flight";
import EarlierFill from "./EarlierFill";
import type { EarlierAnswers } from "@/socket/studio-connection";
import EditedNote from "./EditedNote";
import ReportFields, { type Was } from "./ReportFields";
import { filesOf, producedOf, refusalOf, shownOf, type ReportField, type StandInAction, type ReportOutcome, type SendEvent } from "./stand-in-report";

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
  const { isInFlight, track } = useInFlight();
  const { hasSettled, settle } = useSettled(was);
  const { fields, others, outputs } = groupsOf(chosen);

  const submit = () => {
    if (chosen.kind === "event") return track(sendEvent?.(chosen.event, chosen.payload));
    const shown = shownOf(outputs, sides, entered, picked);
    const refused = refusalOf(fields, shown.entered, shown.picked);
    setRefusal(refused);
    if (refused) return;
    track(report({ outcome: chosen.outcome, produced: producedOf(outputs, shown.entered), files: filesOf(outputs, shown.entered, shown.picked) }));
  };

  return (
    <form className={styles.form} onClickCapture={settle} onInputCapture={settle} onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <EarlierFill earlier={earlier} node={node} actions={actions} fill={answer.fill} settled={hasSettled} />
      {mock}
      <p className={styles.outcomeLabel}>Outcome</p>
      <OutcomeChoices actions={actions} chosen={chosen.outcome} onChoose={(outcome) => { choose(outcome); setRefusal(undefined); }} />
      <OutcomeChange was={was?.outcome} chosen={chosen.outcome} />
      <ReportFields fields={fields} entered={entered} picked={picked} sides={sides} setSide={setSide} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
      <OtherOutputs others={others} entered={entered} picked={picked} sides={sides} setSide={setSide} was={was} setEntered={setEntered} setPicked={setPicked} listFolder={listFolder} />
      <button type="submit" disabled={isInFlight}>{chosen.kind === "event" ? `Send ${chosen.event}` : `${verb} ${chosen.outcome}`}</button>
      {refusal && <p role="alert">{refusal}</p>}
    </form>
  );
}

/** Whether the person has touched the form, so a later earlier-answer fill never overwrites their entries. */
function useSettled(was: Was | undefined) {
  const hasSettled = useRef(Boolean(was));
  const settle = () => { hasSettled.current = true; };

  return { hasSettled, settle };
}

function groupsOf(action: StandInAction): { fields: ReportField[]; others: ReportField[]; outputs: ReportField[] } {
  if (!isReport(action)) return { fields: [], others: [], outputs: [] };

  return { fields: action.fields, others: action.others, outputs: outputsOf(action) };
}

function OtherOutputs({ others, ...fieldProps }: Omit<ComponentProps<typeof ReportFields>, "fields"> & { others: ReportField[] }) {
  const labelId = useId();
  if (others.length === 0) return null;

  return (
    <div role="group" aria-labelledby={labelId} className={styles.others}>
      <p id={labelId} className={styles.outcomeLabel}>Not read by the next station</p>
      <ReportFields {...fieldProps} fields={others} />
    </div>
  );
}

function OutcomeChoices({ actions, chosen, onChoose }: { actions: StandInAction[]; chosen: string; onChoose: (outcome: string) => void }) {
  const groupName = useId();

  return (
    <div role="radiogroup" aria-label="Outcome" className={styles.outcomes}>
      {actions.map((action) => <ActionChoice key={action.outcome} action={action} groupName={groupName} isChosen={action.outcome === chosen} onChoose={() => onChoose(action.outcome)} />)}
    </div>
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
