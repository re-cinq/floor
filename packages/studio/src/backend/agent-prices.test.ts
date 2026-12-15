import { describe, expect, it } from "vitest";
import { pricesOf } from "./agent-prices.js";

describe("pricesOf", () => {
  it("lists a model with an input and an output price", () => {
    expect(pricesOf({ settings: { prices: { "gpt-6.1-sol": { input_per_million: 2, output_per_million: 8 } } } })).toEqual([["gpt-6.1-sol", { inputPerMillion: 2, outputPerMillion: 8 }]]);
  });

  it("keeps cache read 0.5 and cache write 3 beside input 2 and output 8", () => {
    const prices = { "claude-x": { input_per_million: 2, output_per_million: 8, cache_read_per_million: 0.5, cache_write_per_million: 3 } };

    expect(pricesOf({ settings: { prices } })).toEqual([["claude-x", { inputPerMillion: 2, outputPerMillion: 8, cacheReadPerMillion: 0.5, cacheWritePerMillion: 3 }]]);
  });

  it("ignores a model with only an input price", () => {
    expect(pricesOf({ settings: { prices: { "gpt-6.1-sol": { input_per_million: 2 } } } })).toEqual([]);
  });

  it("is empty when the agent file states no prices", () => {
    expect(pricesOf({ settings: {} })).toEqual([]);
  });
});
