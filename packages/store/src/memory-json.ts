// The JSON form of the memory state: Date, Map and Buffer become one-key tags ($date, $map, $bytes), and plain keys that start with $ are escaped so user data can never be read as a tag.

export function stringifyMemoryJson(value: unknown): string {
  return JSON.stringify(value, tagValue);
}

/** Throws on text that is not JSON. */
export function parseMemoryJson(text: string): unknown {
  return JSON.parse(text, reviveTagged);
}

// JSON.stringify runs Date.prototype.toJSON before the replacer, so the raw value is read from the holder.
function tagValue(this: Record<string, unknown>, key: string, value: unknown): unknown {
  const raw = this[key];
  if (raw instanceof Date) return { $date: raw.toISOString() };
  if (raw instanceof Map) return { $map: [...raw] };
  if (Buffer.isBuffer(raw)) return { $bytes: raw.toString("base64") };

  return isRecord(value) ? mapKeys(value, escapeKey) : value;
}

function reviveTagged(key: string, value: unknown): unknown {
  return isRecord(value) ? reviveTaggedRecord(value) : value;
}

// An encoded record with any $ key has every one of them as $$, so a $$ key marks a record that was escaped and is no tag.
function reviveTaggedRecord(record: Record<string, unknown>): unknown {
  if (Object.keys(record).some(isEscapedKey)) return mapKeys(record, unescapeKey);

  const { $map, $date, $bytes } = record;
  if (Array.isArray($map)) return new Map($map as [unknown, unknown][]);
  if (typeof $date === "string") return new Date($date);
  if (typeof $bytes === "string") return Buffer.from($bytes, "base64");

  return record;
}

function isEscapedKey(key: string): boolean {
  return key.startsWith("$$");
}

function escapeKey(key: string): string {
  return key.startsWith("$") ? `$${key}` : key;
}

function unescapeKey(key: string): string {
  return key.startsWith("$") ? key.slice(1) : key;
}

function mapKeys(record: Record<string, unknown>, rename: (key: string) => string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([key, entry]) => [rename(key), entry]));
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
