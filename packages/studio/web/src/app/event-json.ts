import type { StandInAction } from "./stand-in-report";

export interface ReportedEvent {
  name: "station_run.reported";
  payload: { visitId: string; worker: "studio"; report: { outcome: string; produced: Record<string, string> } };
}

export function eventTextOf(event: ReportedEvent): string {
  return JSON.stringify(event, null, 2);
}

export function exampleEventOf(floorVisitId: string, action: StandInAction): ReportedEvent {
  return { name: "station_run.reported", payload: { visitId: floorVisitId, worker: "studio", report: { outcome: action.outcome, produced: {} } } };
}
