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
  const produced = Object.fromEntries([...action.fields, ...action.others].map((field) => [field.name, placeholderOf(field)]));

  return { name: "station_run.reported", payload: { visitId: floorVisitId, worker: "studio", report: { outcome: action.outcome, produced } } };
}

function placeholderOf(field: ReportField): string {
  if (field.kind === "file") return "<blob hash>";

  return field.enum?.[0] ?? "";
}

export function jsonErrorOf(text: string): string | undefined {
  try {
    JSON.parse(text);

    return undefined;
  } catch (error) {
    return String(error).replace(/^SyntaxError: /, "");
  }
}

export function curlOf(url: string, text: string): string {
  return `curl -X POST '${url}/events' -H 'Content-Type: application/json' -H "Authorization: Bearer $FLOOR_SERVICE_TOKEN" --data-binary @- <<'EOF'\n${text}\nEOF`;
}

const FIRST_SUCCESS = 200;
const FIRST_REDIRECT = 300;

export function floorAnswerOf(status: number, body: string): string | undefined {
  if (status >= FIRST_SUCCESS && status < FIRST_REDIRECT) return undefined;

  return `The floor answered ${status}: ${detailOf(body)}`;
}

function detailOf(body: string): string {
  const detail: unknown = parsedOrUndefined(body)?.detail;

  return typeof detail === "string" ? detail : body;
}

function parsedOrUndefined(body: string): { detail?: unknown } | undefined {
  try {
    const parsed: unknown = JSON.parse(body);

    return typeof parsed === "object" && parsed !== null ? parsed : undefined;
  } catch {
    return undefined;
  }
}
