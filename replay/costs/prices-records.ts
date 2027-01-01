// What an llm_call record holds of one call: the model, what the agent said of it and where its price came from.
import type { Visit } from "@floor/store";

export type { Run, Visit } from "@floor/store";

export interface LlmCall {
  visit: Visit;
  model: string;
  said: "price" | "tokens";
  source: "agent" | "definition" | "none";
}

interface NotedCall {
  costUsd?: number;
  unpriced?: string[];
  models?: Record<string, Record<string, number>>;
}

export function llmCall(visit: Visit, body: unknown): LlmCall {
  const noted = body as NotedCall;
  const [name, counts] = Object.entries(noted.models ?? {})[0]!;
  const model = name.replace("model-", "");

  if ("cost_usd" in counts) return { visit, model, said: "tokens", source: "definition" };

  return noted.unpriced?.includes(name) ? { visit, model, said: "tokens", source: "none" } : { visit, model, said: "price", source: "agent" };
}
