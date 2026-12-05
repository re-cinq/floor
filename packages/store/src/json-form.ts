// The JSON form Postgres gives a stored body, which the in-memory stores reproduce.

/** The body's type is kept, so it must be JSON-only (a Date field comes back a string). Postgres keeps bodies as jsonb, so they come back in JSON form: no undefined, Dates as strings, keys in jsonb's order (shorter first, then by bytes) at every depth. Integer-like keys still come first, in numeric order: a JS object puts them there, and node-pg's JSON.parse of the Pg row does the same. */
export function toJsonForm<Body>(body: Body): Body {
  return sortKeys(JSON.parse(JSON.stringify(body))) as Body;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);

  if (value === null || typeof value !== "object") return value;

  const entries = Object.entries(value).sort(([first], [second]) => compareJsonbKeys(first, second));

  return Object.fromEntries(entries.map(([key, child]) => [key, sortKeys(child)]));
}

function compareJsonbKeys(first: string, second: string): number {
  return Buffer.byteLength(first) - Buffer.byteLength(second) || Buffer.compare(Buffer.from(first), Buffer.from(second));
}
