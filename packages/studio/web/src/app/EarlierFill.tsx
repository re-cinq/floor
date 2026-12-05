import { useId, useState } from "react";
import type { EarlierAnswers } from "@/socket/studio-connection";
import { isReport } from "./event-json";
import { initialAnswerOf } from "./ReplayAnswerForm";
import type { InitialAnswer } from "./use-answer";
import type { StandInAction } from "./stand-in-report";

interface EarlierFillProps {
  earlier: EarlierAnswers | undefined;
  node: string | undefined;
  actions: StandInAction[];
  fill: (initial: InitialAnswer) => void;
}

const folderName = (folder: string) => folder.split("/").filter(Boolean).pop() ?? folder;

export default function EarlierFill({ earlier, node, actions, fill }: EarlierFillProps) {
  const selectId = useId();
  const [chosenIndex, setChosenIndex] = useState(0);
  const reportActions = actions.filter(isReport);
  const listed = (earlier ?? []).filter((answer) => reportActions.some((action) => action.outcome === answer.outcome));
  if (listed.length === 0) return null;

  return (
    <div>
      <label htmlFor={selectId}>Fill from</label>
      <select id={selectId} value={chosenIndex} onChange={(event) => setChosenIndex(Number(event.target.value))}>
        {listed.map((answer, index) => <option key={answer.visit + answer.run} value={index}>{`${folderName(answer.folder)} · ${node}, round ${answer.iteration} · ${answer.outcome}`}</option>)}
      </select>
      <button type="button" data-quiet onClick={() => fill(initialAnswerOf(listed[chosenIndex], reportActions))}>Fill</button>
    </div>
  );
}
