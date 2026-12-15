import type { ModelPrice } from "@re-cinq/floor-contracts";

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The models an agent file gives both an input and an output price, with the cache prices it states beside them, as the floor reads them. */
export function pricesOf({ settings }: { settings: Record<string, unknown> }): [string, ModelPrice][] {
  const prices = isRecord(settings.prices) ? settings.prices : {};

  return Object.entries(prices).flatMap(([model, entry]) => {
    const price = isRecord(entry) ? priceOf(entry) : undefined;

    return price ? [[model, price]] : [];
  });
}

function priceOf(entry: Record<string, unknown>): ModelPrice | undefined {
  const [input, output, cacheRead, cacheWrite] = ["input_per_million", "output_per_million", "cache_read_per_million", "cache_write_per_million"].map((key) => numberOf(entry[key]));

  if (input === undefined || output === undefined) return undefined;

  return { inputPerMillion: input, outputPerMillion: output, ...(cacheRead !== undefined && { cacheReadPerMillion: cacheRead }), ...(cacheWrite !== undefined && { cacheWritePerMillion: cacheWrite }) };
}

function numberOf(value: unknown): number | undefined {
  return typeof value === "number" ? value : undefined;
}
