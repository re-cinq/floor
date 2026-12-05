import AnswerForm from "./AnswerForm";
import { useAnswer, type InitialAnswer } from "./use-answer";
import type { ListFolder } from "./PathPicker";
import { outputsOf, type ReportAction } from "./event-json";
import type { Produced, ReportField, StandInAnswer } from "./stand-in-report";
import type { EarlierAnswers, TestReadResult } from "@/socket/studio-connection";

type ReportedVisit = NonNullable<TestReadResult["visits"][number]["report"]>;

export interface Replaying {
  actions: ReportAction[];
  initial: InitialAnswer;
  listFolder: ListFolder | undefined;
  onReplay: (answer: StandInAnswer) => void;
}

export default function ReplayAnswerForm({ actions, initial, listFolder, onReplay, earlier, node, onCancel }: Replaying & { earlier: EarlierAnswers; node: string; onCancel: () => void }) {
  const answer = useAnswer(actions, initial);

  return (
    <>
      <AnswerForm actions={actions} report={onReplay} listFolder={listFolder} answer={answer} verb="Replay with" was={initial} earlier={earlier} node={node} />
      <button type="button" onClick={onCancel}>Cancel</button>
    </>
  );
}

export function initialAnswerOf(report: ReportedVisit, actions: ReportAction[]): InitialAnswer {
  const reported = actions.find((action) => action.outcome === report.outcome);
  const outputs = reported ? outputsOf(reported) : [];

  return { outcome: report.outcome, entered: producedOfKind(report, outputs, "value"), picked: producedOfKind(report, outputs, "file") };
}

function producedOfKind(report: ReportedVisit, fields: ReportField[], kind: ReportField["kind"]): Produced {
  const names = fields.filter((field) => field.kind === kind).map((field) => field.name);

  return Object.fromEntries(Object.entries(report.produced ?? {}).filter(([name]) => names.includes(name)));
}
