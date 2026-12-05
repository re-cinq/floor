// What an llm_call record's body says and the rules both cost readers share: the SQL in costs.ts restates them in jsonb, the in-memory fold and records read them here.

// snake_case is how an agent's transcript names its counts, a third-party shape rather than ours to rename.
/* eslint-disable @typescript-eslint/naming-convention */
export interface TokenCounts {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
}

export interface LlmCallBody {
  costUsd?: number | null;
  usage?: TokenCounts;
  models?: Record<string, TokenCounts & { cost_usd?: number }>;
  unpriced?: string[];
}
/* eslint-enable @typescript-eslint/naming-convention */

/** A record names models when they account for its cost: where it has a cost and no model has one, the cost is the record's. Mirrors NAMES_MODELS in costs.ts. */
export function namesModels(body: LlmCallBody): boolean {
  const models = Object.values(body.models ?? {});

  return models.length > 0 && (body.costUsd == null || models.some((counted) => counted.cost_usd !== undefined));
}

/** Whether the record states a price: the opposite of a missing cost. */
export function statesCost(body: unknown): boolean {
  return typeof body === "object" && body !== null && (body as LlmCallBody).costUsd != null;
}
