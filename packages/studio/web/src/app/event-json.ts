import type { ReportField, StandInAction } from "./stand-in-report";

export type ReportAction = Extract<StandInAction, { kind: "report" }>;

export interface ReportedEvent {
  name: "station_run.reported";
  payload: { visitId: string; worker: "studio"; report: { outcome: string; produced: Record<string, string> } };
}

export function eventTextOf(event: ReportedEvent): string {
  return JSON.stringify(event, null, 2);
}

export function exampleEventOf(floorVisitId: string, action: ReportAction): ReportedEvent {
  const produced = Object.fromEntries(action.fields.map((field) => [field.name, placeholderOf(field)]));

  return { name: "station_run.reported", payload: { visitId: floorVisitId, worker: "studio", report: { outcome: action.outcome, produced } } };
}

function placeholderOf(field: ReportField): string {
  if (field.kind === "file") return "<blob hash>";

  return field.enum?.[0] ?? "";
}
