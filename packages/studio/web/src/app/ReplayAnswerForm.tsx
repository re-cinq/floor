import AnswerForm from "./AnswerForm";
import { useAnswer, type InitialAnswer } from "./use-answer";
import type { ListFolder } from "./PathPicker";
import type { StandInAction, StandInAnswer } from "./stand-in-report";
import type { TestReadResult } from "@/socket/studio-connection";

export interface Replaying {
  actions: StandInAction[];
  initial: InitialAnswer;
  listFolder: ListFolder | undefined;
  onReplay: (answer: StandInAnswer) => void;
}

export default function ReplayAnswerForm({ actions, initial, listFolder, onReplay, onCancel }: Replaying & { onCancel: () => void }) {
  const answer = useAnswer(actions, initial);

  return (
    <>
      <AnswerForm actions={actions} report={onReplay} sendEvent={() => undefined} listFolder={listFolder} answer={answer} verb="Replay with" />
      <button type="button" onClick={onCancel}>Cancel</button>
    </>
  );
}

export function initialAnswerOf(report: NonNullable<TestReadResult["visits"][number]["report"]>, actions: StandInAction[]): InitialAnswer {
  const reported = actions.find((action) => action.outcome === report.outcome);
  const fields = reported?.kind === "report" ? reported.fields : [];
  const valueNames = fields.filter((field) => field.kind === "value").map((field) => field.name);
  const entered = Object.fromEntries(Object.entries(report.produced ?? {}).filter(([name]) => valueNames.includes(name)));

  return { outcome: report.outcome, entered };
}
