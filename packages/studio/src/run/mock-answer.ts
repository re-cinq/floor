import { z } from "zod";
import { parseJsonText } from "../backend/parse-json-text.js";
import type { OutcomeField } from "../test-run/outcome-fields.js";
import type { ReportAction } from "../test-run/stand-in-actions.js";

export type MockAnswer = { produced: Record<string, string>; files: Record<string, string> } | { refusal: string };

const replySchema = z.object({
  produced: z.record(z.string(), z.unknown()).default({}),
  files: z.record(z.string(), z.unknown()).default({}),
});

export function mockAnswerOf(replyText: string, action: ReportAction): MockAnswer {
  const reply = replySchema.safeParse(parseJsonText<unknown>(unfenced(replyText)));

  if (!reply.success) {
    return { refusal: "the reply is not a JSON object" };
  }

  const nonText = [...Object.entries(reply.data.produced), ...Object.entries(reply.data.files)].find(([, value]) => typeof value !== "string");

  if (nonText) {
    return { refusal: `${nonText[0]} is not text` };
  }

  const produced = textsOf(reply.data.produced);
  const files = textsOf(reply.data.files);
  const refusal = firstRefusalOf(action.fields, produced, files);

  return refusal ? { refusal } : { produced: keptOf(action.fields, "value", produced), files: keptOf(action.fields, "file", files) };
}

function firstRefusalOf(fields: OutcomeField[], produced: Record<string, string>, files: Record<string, string>): string | undefined {
  const givenOf = (field: OutcomeField) => (field.kind === "file" ? files : produced)[field.name];

  return fields.map((field) => invalidRefusalOf(field, givenOf(field))).find(Boolean) ?? fields.map((field) => missingRefusalOf(field, givenOf(field))).find(Boolean);
}

function textsOf(given: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(given).flatMap(([name, value]) => (typeof value === "string" ? [[name, value]] : [])));
}

function unfenced(replyText: string): string {
  return /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(replyText.trim())?.[1] ?? replyText;
}

function keptOf(fields: OutcomeField[], kind: OutcomeField["kind"], given: Record<string, string>): Record<string, string> {
  const declaredNames = fields.filter((field) => field.kind === kind).map(({ name }) => name);

  return Object.fromEntries(Object.entries(given).filter(([name]) => declaredNames.includes(name)));
}

function missingRefusalOf(field: OutcomeField, text: string | undefined): string | undefined {
  return text === undefined && field.required ? `${field.name} is required` : undefined;
}

function invalidRefusalOf(field: OutcomeField, text: string | undefined): string | undefined {
  return text === undefined ? undefined : (enumRefusalOf(field, text) ?? jsonRefusalOf(field, text));
}

function enumRefusalOf({ name, enum: allowed }: OutcomeField, text: string): string | undefined {
  return allowed && !allowed.includes(text) ? `${name} cannot be ${text}: allowed ${allowed.join(", ")}` : undefined;
}

function jsonRefusalOf({ name, kind, path }: OutcomeField, text: string): string | undefined {
  if (kind !== "file" || !path?.endsWith(".json")) {
    return undefined;
  }

  try {
    JSON.parse(text);

    return undefined;
  } catch (error) {
    return `${name} is not JSON: ${String(error)}`;
  }
}
