import { useId, useLayoutEffect, useState, type RefObject } from "react";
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
  settled: RefObject<boolean>;
}

const folderName = (folder: string) => folder.slice(folder.lastIndexOf("/") + 1);

export default function EarlierFill({ earlier, node, actions, fill, settled }: EarlierFillProps) {
  const reportActions = actions.filter(isReport);
  const listed = (earlier ?? []).flatMap((answer) => reportActions.filter((action) => action.outcome === answer.outcome).map((action) => ({ answer, action })));
  const [lastAnswer, setLastAnswer] = useState<EarlierAnswers[number]>();

  useLayoutEffect(() => {
    if (settled.current || !earlier?.length) return;
    settled.current = true;
    if (listed[0]?.answer !== earlier[0]) return;
    fill(fillOf(listed[0], reportActions));
    setLastAnswer(earlier[0]);
  });

  const labelId = useId();
  const [chosenIndex, setChosenIndex] = useState(0);

  if (listed.length === 0) return null;

  const clear = () => {
    fill(blankAnswer(actions));
    setLastAnswer(undefined);
  };

  return (
    <div className={styles.fillFrom}>
      {lastAnswer && <LastAnswer reportedAt={lastAnswer.reportedAt} clear={clear} />}
      <p id={labelId} className={styles.outcomeLabel}>Fill from</p>
      <select aria-labelledby={labelId} data-fit value={chosenIndex} onChange={(event) => setChosenIndex(Number(event.target.value))}>
        {listed.map(({ answer }, index) => <option key={answer.visit + answer.run} value={index}>{`${folderName(answer.folder)} · ${node}, round ${answer.iteration} · ${answer.outcome}`}</option>)}
      </select>
      <button type="button" data-quiet onClick={() => fill(fillOf(listed[chosenIndex], reportActions))}>Fill</button>
    </div>
  );
}

const blankAnswer = (actions: StandInAction[]): InitialAnswer => ({ outcome: actions[0].outcome, entered: {}, picked: {} });

function LastAnswer({ reportedAt, clear }: { reportedAt: string; clear: () => void }) {
  const date = new Date(reportedAt);

  return (
    <p>
      <span>{`Last answer, ${date.toLocaleDateString([], { dateStyle: "medium" })} ${date.toLocaleTimeString([], { timeStyle: "short" })}`}</span>
      <button type="button" data-quiet onClick={clear}>Clear</button>
    </p>
  );
}

function fillOf({ answer, action }: { answer: EarlierAnswers[number]; action: ReportAction }, actions: ReportAction[]): InitialAnswer {
  const initial = initialAnswerOf(answer, actions);
  const fields = outputsOf(action);
  const isInEnum = ([name, value]: [string, string]) => (fields.find((field) => field.name === name)?.enum ?? [value]).includes(value);

  return { ...initial, entered: Object.fromEntries(Object.entries(initial.entered).filter(isInEnum)) };
}
