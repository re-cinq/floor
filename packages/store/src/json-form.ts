// The JSON form Postgres gives a stored body, which the in-memory stores reproduce.

/** Postgres keeps bodies as jsonb, so they come back in JSON form: no undefined, Dates as strings. */
export function toJsonForm(body: unknown): unknown {
  return JSON.parse(JSON.stringify(body));
}
