import type { ModelPrice } from "@re-cinq/floor-contracts";

const TOKENS_PER_MILLION = 1_000_000;
/** A millionth of a dollar: past it is the arithmetic's noise, and no price. */
const DECIMALS = 6;

/** Token counts under the names `usage` goes by, whichever agent counted. */
export type TokenCounts = Record<string, number>;

/** What the counts cost at the price, in dollars, unrounded. */
export function costOfTokens(price: ModelPrice, counts: TokenCounts): number {
  const costs = Object.entries(ratesOf(price)).map(([counted, rate]) => (counts[counted] ?? 0) * rate);

  return costs.reduce((sum, cost) => sum + cost, 0) / TOKENS_PER_MILLION;
}

export function roundedUsd(cost: number): number {
  return Number(cost.toFixed(DECIMALS));
}

// By the name each count goes by. What was read from the cache, or written to it, is priced as any other reading unless the definition states otherwise.
function ratesOf(price: ModelPrice): Record<string, number> {
  return {
    input_tokens: price.inputPerMillion,
    cache_read_input_tokens: price.cacheReadPerMillion ?? price.inputPerMillion,
    cache_creation_input_tokens: price.cacheWritePerMillion ?? price.inputPerMillion,
    output_tokens: price.outputPerMillion,
  };
}
