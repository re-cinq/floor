// Content hash of a versioned definition (line, station, or agent definition); ported from lore's definition-hash.ts. See README.md.

import { createHash } from "node:crypto";

// Prose on the body and on the entries of its lists; a key of that name anywhere else is content.
const PROSE_KEYS = new Set(["description", "outcomeDescriptions"]);

export function definitionHash(body: unknown): string {
  return createHash("sha256").update(canonicalJson(definitionContent(body))).digest("hex");
}

function definitionContent(body: unknown): unknown {
  const content = withoutProse(body);

  if (!isRecord(content)) {
    return content;
  }

  const fields = Object.entries(content).map(([key, field]) => [key, Array.isArray(field) ? field.map(withoutProse) : field]);

  return Object.fromEntries(fields);
}

function withoutProse(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }

  return Object.fromEntries(Object.entries(value).filter(([key]) => !PROSE_KEYS.has(key)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }

  if (value === null || typeof value !== "object") {
    return JSON.stringify(value ?? null);
  }

  const fields = Object.entries(value)
    .filter(([, fieldValue]) => fieldValue !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : 1))
    .map(([key, fieldValue]) => `${JSON.stringify(key)}:${canonicalJson(fieldValue)}`);

  return `{${fields.join(",")}}`;
}
