import { z } from "zod";
import type { OutcomeField } from "../test-run/outcome-fields.js";
import type { ReportAction } from "../test-run/stand-in-actions.js";

export type MockAnswer = { produced: Record<string, string>; files: Record<string, string> } | { refusal: string };

const replySchema = z.object({
  produced: z.record(z.string(), z.string()).optional(),
  files: z.record(z.string(), z.string()).optional(),
});

export function mockAnswerOf(replyText: string, action: ReportAction): MockAnswer {
  const reply = replySchema.safeParse(parsedJson(unfenced(replyText)));

  if (!reply.success) {
    return { refusal: "the reply is not a JSON object" };
  }

  const produced = reply.data.produced ?? {};
  const files = reply.data.files ?? {};
  const refusal = firstRefusalOf(action.fields, produced, files);

  return refusal ? { refusal } : { produced: keptOf(action, "value", produced), files: keptOf(action, "file", files) };
}

function firstRefusalOf(fields: OutcomeField[], produced: Record<string, string>, files: Record<string, string>): string | undefined {
  return fields.map((field) => refusalOf(field, field.kind === "file" ? files : produced)).find(Boolean);
}

function unfenced(replyText: string): string {
  return /^```(?:json)?\s*\n([\s\S]*?)\n```$/.exec(replyText.trim())?.[1] ?? replyText;
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function keptOf(action: ReportAction, kind: OutcomeField["kind"], given: Record<string, string>): Record<string, string> {
  const declared = action.fields.filter((field) => field.kind === kind && field.name in given);

  return Object.fromEntries(declared.map(({ name }) => [name, given[name]!]));
}

function refusalOf(field: OutcomeField, given: Partial<Record<string, string>>): string | undefined {
  const text = given[field.name];

  if (text === undefined) {
    return field.required ? `${field.name} is required` : undefined;
  }

  return enumRefusalOf(field, text) ?? jsonRefusalOf(field, text);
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
    return `${name} is not JSON: ${error instanceof Error ? error.message : String(error)}`;
  }
}
