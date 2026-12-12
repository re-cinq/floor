import type { ModelRow } from "../protocol.js";
import type { AgentView } from "../view.js";

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The models an agent file gives both an input and an output price. */
export function pricesOf({ settings }: AgentView): [string, ModelRow["price"]][] {
  const prices = isRecord(settings.prices) ? settings.prices : {};

  return Object.entries(prices).flatMap(([model, entry]) => {
    const input = isRecord(entry) ? entry.input_per_million : undefined;
    const output = isRecord(entry) ? entry.output_per_million : undefined;

    return typeof input === "number" && typeof output === "number" ? [[model, { inputPerMillion: input, outputPerMillion: output }]] : [];
  });
}
