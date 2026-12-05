import { z } from "zod";
import type { Produced, ReportField, StandInAction } from "./stand-in-report";

export type ReportAction = Extract<StandInAction, { kind: "report" }>;

export function outputsOf(action: ReportAction): ReportField[] {
  return [...action.fields, ...action.others];
}

export interface ReportedEvent {
  name: "station_run.reported";
  payload: { visitId: string; worker: "studio"; report: { outcome: string; produced: Record<string, string> } };
}

export function eventTextOf(event: ReportedEvent): string {
  return JSON.stringify(event, null, 2);
}

export function exampleActionOf(chosen: StandInAction, actions: StandInAction[]): ReportAction | undefined {
  return isReport(chosen) ? chosen : actions.find(isReport);
}

export function isReport(action: StandInAction): action is ReportAction {
  return action.kind === "report";
}

export function exampleEventOf(floorVisitId: string, action: ReportAction, entered: Produced = {}, hashes: Produced = {}): ReportedEvent {
  const given = (field: ReportField) => field.required || Boolean(givenOf(field, entered, hashes));
  const produced = Object.fromEntries(outputsOf(action).filter(given).map((field) => [field.name, valueOf(field, entered, hashes)]));

  return { name: "station_run.reported", payload: { visitId: floorVisitId, worker: "studio", report: { outcome: action.outcome, produced } } };
}

function givenOf(field: ReportField, entered: Produced, hashes: Produced): string | undefined {
  return field.kind === "file" ? hashes[field.name] : entered[field.name];
}

function valueOf(field: ReportField, entered: Produced, hashes: Produced): string {
  return givenOf(field, entered, hashes) || placeholderOf(field);
}

function placeholderOf(field: ReportField): string {
  if (field.kind === "file") return `<blob hash of ${field.name}>`;

  return field.enum?.[0] ?? "";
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

const detailShape = z.object({ detail: z.string() });

function detailOf(body: string): string {
  const parsed = parseJson(body);
  const detail = "value" in parsed ? detailShape.safeParse(parsed.value) : undefined;

  return detail?.success ? detail.data.detail : body;
}

const reportedEventShape = z.object({
  name: z.literal("station_run.reported"),
  payload: z.object({ report: z.object({ outcome: z.string(), produced: z.record(z.string(), z.string()) }) }),
});

export interface EventCheck {
  nodeId: string;
  stationId: string;
  actions: StandInAction[];
}

export type EventRead = { outcome: string; produced: Produced } | { refusal: string };

export function answerOfEventText(text: string, check: EventCheck): EventRead {
  const parsed = parseJson(text);

  if ("error" in parsed) return { refusal: `Not JSON: ${parsed.error}` };

  const shape = reportedEventShape.safeParse(parsed.value);

  if (!shape.success) return { refusal: "Not a station_run.reported event with payload.report.outcome" };

  const { payload } = shape.data;
  const { outcome, produced } = payload.report;
  const outputs = outputFieldsOf(check.actions);
  const refusal =
    outcomeRefusalOf(check, outcome) ?? undeclaredRefusalOf(check.stationId, produced, outputs) ?? outsideEnumRefusalOf(check.stationId, produced, outputs);

  return refusal === undefined ? { outcome, produced } : { refusal };
}

function outcomeRefusalOf(check: EventCheck, outcome: string): string | undefined {
  const outcomes = check.actions.map((action) => action.outcome);

  return outcomes.includes(outcome)
    ? undefined
    : `${check.nodeId} cannot report ${outcome}: its station ${check.stationId} has the outcomes ${outcomes.join(", ")}`;
}

export function outputFieldsOf(actions: StandInAction[]): ReportField[] {
  return actions.flatMap((action) => (isReport(action) ? outputsOf(action) : []));
}

export function enteredOfEvent(entered: Produced, produced: Produced, outputs: ReportField[]): Produced {
  const kept = outputs.flatMap((field): [string, string][] => {
    const source = field.kind === "file" ? entered : produced;

    return field.name in source ? [[field.name, source[field.name]]] : [];
  });

  return Object.fromEntries(kept);
}

function undeclaredRefusalOf(stationId: string, produced: Produced, outputs: ReportField[]): string | undefined {
  const foreignName = Object.keys(produced).find((name) => !outputs.some((field) => field.name === name));

  return foreignName === undefined ? undefined : `${foreignName} is not an output of station ${stationId}`;
}

function outsideEnumRefusalOf(stationId: string, produced: Produced, outputs: ReportField[]): string | undefined {
  const refusals = Object.entries(produced).flatMap(([name, value]) => {
    const allowed = outputs.find((field) => field.name === name && field.enum)?.enum;

    return allowed && !allowed.includes(value) ? [`${name} cannot be ${value}: station ${stationId} allows ${allowed.join(", ")}`] : [];
  });

  return refusals[0];
}

type Parsed = { value: unknown } | { error: string };

function parseJson(text: string): Parsed {
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    return { error: String(error).replace(/^SyntaxError: /, "") };
  }
}
