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

const baseName = (folder: string) => folder.split("/").filter(Boolean).pop() ?? folder;

export default function EarlierFill({ earlier, node, actions, fill }: EarlierFillProps) {
  const selectId = useId();
  const [picked, setPicked] = useState(0);
  const reportActions = actions.filter(isReport);
  const usable = (earlier ?? []).filter((answer) => reportActions.some((action) => action.outcome === answer.outcome));
  if (usable.length === 0) return null;

  return (
    <div>
      <label htmlFor={selectId}>Fill from</label>
      <select id={selectId} value={picked} onChange={(event) => setPicked(Number(event.target.value))}>
        {usable.map((answer, index) => <option key={answer.visit + answer.run} value={index}>{`${baseName(answer.folder)} · ${node}, round ${answer.iteration} · ${answer.outcome}`}</option>)}
      </select>
      <button type="button" data-quiet onClick={() => fill(initialAnswerOf(usable[picked], reportActions))}>Fill</button>
    </div>
  );
}
