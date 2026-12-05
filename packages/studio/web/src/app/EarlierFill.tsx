import { useId, useState } from "react";
import type { EarlierAnswers } from "@/socket/studio-connection";
import { isReport, outputsOf } from "./event-json";
import { initialAnswerOf } from "./ReplayAnswerForm";
import type { InitialAnswer } from "./use-answer";
import type { StandInAction } from "./stand-in-report";
import type { ReportAction } from "./event-json";
import styles from "./answer-form.module.css";

interface EarlierFillProps {
  earlier: EarlierAnswers | undefined;
  node: string | undefined;
  actions: StandInAction[];
  fill: (initial: InitialAnswer) => void;
}

const folderName = (folder: string) => folder.slice(folder.lastIndexOf("/") + 1);

export default function EarlierFill({ earlier, node, actions, fill }: EarlierFillProps) {
  const labelId = useId();
  const [chosenIndex, setChosenIndex] = useState(0);
  const reportActions = actions.filter(isReport);
  const listed = (earlier ?? []).flatMap((answer) => reportActions.filter((action) => action.outcome === answer.outcome).map((action) => ({ answer, action })));
  if (listed.length === 0) return null;

  return (
    <div className={styles.fillFrom}>
      <p id={labelId} className={styles.outcomeLabel}>Fill from</p>
      <select aria-labelledby={labelId} data-fit value={chosenIndex} onChange={(event) => setChosenIndex(Number(event.target.value))}>
        {listed.map(({ answer }, index) => <option key={answer.visit + answer.run} value={index}>{`${folderName(answer.folder)} · ${node}, round ${answer.iteration} · ${answer.outcome}`}</option>)}
      </select>
      <button type="button" data-quiet onClick={() => fill(fillOf(listed[chosenIndex], reportActions))}>Fill</button>
    </div>
  );
}

function fillOf({ answer, action }: { answer: EarlierAnswers[number]; action: ReportAction }, actions: ReportAction[]): InitialAnswer {
  const initial = initialAnswerOf(answer, actions);
  const fields = outputsOf(action);
  const isInEnum = ([name, value]: [string, string]) => (fields.find((field) => field.name === name)?.enum ?? [value]).includes(value);

  return { ...initial, entered: Object.fromEntries(Object.entries(initial.entered).filter(isInEnum)) };
}
