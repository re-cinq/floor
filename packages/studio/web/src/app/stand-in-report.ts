import type { TestReadResult } from "@/socket/studio-connection";

export type StandInAction = TestReadResult["actions"][string][number];

export type Produced = Record<string, string>;

export type SuppliedFiles = Record<string, { pasted: string } | { picked: string }>;

export type Side = "paste" | "disk";

export type Sides = Record<string, Side>;

export interface ReportField {
  name: string;
  kind: "value" | "file";
  required: boolean;
  path?: string;
  description?: string;
  enum?: string[];
}

export interface StandInAnswer {
  outcome: string;
  produced: Produced;
  files: SuppliedFiles;
}

export type ReportOutcome = (answer: StandInAnswer) => unknown;

export type SendEvent = (event: string, payload: Record<string, unknown>) => unknown;

export type ReplayChange = { answer: StandInAnswer } | { needs: Record<string, string> };

export type ReplayFrom = (visit: string, change?: ReplayChange) => unknown;

export type ReportVisit = (visit: string, answer: StandInAnswer) => unknown;

export function refusalOf(fields: Pick<ReportField, "name" | "required">[], entered: Produced, picked: Produced = {}): string | undefined {
  const missing = fields.find((field) => field.required && !(entered[field.name] || picked[field.name]));

  return missing && `${missing.name} is required`;
}

export function producedOf(fields: ReportField[], entered: Produced): Produced {
  return Object.fromEntries(fields.filter((field) => field.kind === "value" && entered[field.name]).map(({ name }) => [name, entered[name]]));
}

export function filesOf(fields: ReportField[], entered: Produced, picked: Produced): SuppliedFiles {
  const supplied = (name: string) => (picked[name] ? { picked: picked[name] } : { pasted: entered[name] });

  return Object.fromEntries(fields.filter((field) => field.kind === "file" && (entered[field.name] || picked[field.name])).map(({ name }) => [name, supplied(name)]));
}

export function initialSidesOf(fields: ReportField[], entered: Produced, picked: Produced): Sides {
  const sideOf = (name: string): Side => (entered[name] && !picked[name] ? "paste" : "disk");

  return Object.fromEntries(fields.filter((field) => field.kind === "file").map(({ name }) => [name, sideOf(name)]));
}

export function sideOf(sides: Sides, name: string): Side {
  return sides[name] ?? "disk";
}

export function shownOf(fields: ReportField[], sides: Sides, entered: Produced, picked: Produced): { entered: Produced; picked: Produced } {
  const hiding = (hidden: Side) => fields.filter((field) => field.kind === "file" && sideOf(sides, field.name) === hidden).map(({ name }) => name);
  const without = (values: Produced, names: string[]) => Object.fromEntries(Object.entries(values).filter(([name]) => !names.includes(name)));

  return { entered: without(entered, hiding("disk")), picked: without(picked, hiding("paste")) };
}
