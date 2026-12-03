import type { ReportVisit, SendEvent, StandInAction, StandInAnswer } from "./stand-in-report";
import type { ListFolder } from "./PathPicker";
import type { Answering } from "./VisitInspector";

export interface AnsweringTools {
  report: ReportVisit;
  sendEvent: SendEvent;
  listFolder: ListFolder | undefined;
}

export interface OfferedAnswers {
  visitId: string | undefined;
  stationId: string | undefined;
  actions: StandInAction[] | undefined;
}

export function answeringOf({ visitId, stationId, actions }: OfferedAnswers, { report, sendEvent, listFolder }: AnsweringTools): Answering | undefined {
  if (visitId === undefined || !stationId || !actions?.length) return undefined;

  return { stationId, actions, report: (answer: StandInAnswer) => report(visitId, answer), sendEvent, listFolder };
}
